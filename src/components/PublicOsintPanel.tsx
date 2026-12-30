import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  Languages,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  CalendarClock,
  GitCompare,
  FileText,
  Rss,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Lock,
} from 'lucide-react';
import type {
  CountryProfile,
  IntelCase,
  OsintProcessingStatus,
  PublicOsintRecord,
  PublicOsintSourceType,
  RobotsPolicyStatus,
  SourceOriginLayer,
  SourceReliability,
  InfoCredibility,
  ConfidenceRating,
} from '../types/intel';
import {
  LAWFUL_PUBLIC_SOURCE_CATALOG,
  PUBLIC_SOURCE_TYPES,
  SOURCE_ORIGIN_LAYERS,
  OSINT_PROCESSING_STATUSES,
  buildChronologicalTimeline,
  compareOsintRecords,
  detectDuplicateOsintRecord,
  filterOsintRecords,
  type OsintSearchFilters,
} from '../utils/publicOsint';
import {
  discoverPublicOsintApi,
  fetchPublicOsintUrlApi,
  extractOsintEntitiesEventsAi,
  translateOsintRecordAi,
  compareOsintSourcesAi,
  type DiscoveredOsintHit,
} from '../utils/ai';
import { nowIstDate } from '../utils/time';
import { AiDraftNotice } from './AiDraftNotice';

interface PublicOsintPanelProps {
  osintRecords: PublicOsintRecord[];
  countries: CountryProfile[];
  cases: IntelCase[];
  activeCaseId: string;
  onSaveOsintRecord: (record: PublicOsintRecord) => void;
  onDeleteOsintRecord: (id: string) => void;
  onNotify: (message: string) => void;
  onSendToInvestigation?: (record: PublicOsintRecord) => void;
  onSendToKnowledgeGraph?: (record: PublicOsintRecord) => void;
}

const DISCOVERY_PROVIDERS = [
  { id: 'all', label: 'All Lawful Public APIs' },
  { id: 'federal_register', label: 'US Federal Register' },
  { id: 'gov_uk', label: 'GOV.UK Publications' },
  { id: 'worldbank_docs', label: 'World Bank Documents' },
  { id: 'openalex', label: 'OpenAlex Scholarly' },
  { id: 'crossref', label: 'Crossref DOI Registry' },
  { id: 'gleif', label: 'GLEIF LEI Registry' },
  { id: 'gdelt', label: 'GDELT Global News Index' },
];

export function PublicOsintPanel({
  osintRecords,
  countries,
  cases,
  activeCaseId,
  onSaveOsintRecord,
  onDeleteOsintRecord,
  onNotify,
  onSendToInvestigation,
  onSendToKnowledgeGraph,
}: PublicOsintPanelProps) {
  const [collectorMode, setCollectorMode] = useState<'discover' | 'fetch' | 'manual'>('discover');
  const [subView, setSubView] = useState<'repository' | 'timeline' | 'compare'>('repository');

  // Discovery state
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverProvider, setDiscoverProvider] = useState('all');
  const [discoverCountryId, setDiscoverCountryId] = useState('');
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoverWarnings, setDiscoverWarnings] = useState<string[]>([]);
  const [discoverHits, setDiscoverHits] = useState<DiscoveredOsintHit[]>([]);

  // URL / RSS Fetch state
  const [fetchUrl, setFetchUrl] = useState('');
  const [respectRobots, setRespectRobots] = useState(true);
  const [fetchLoading, setFetchLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchedPayload, setFetchedPayload] = useState<any | null>(null);

  // Manual Excerpt state
  const [manualTitle, setManualTitle] = useState('');
  const [manualUrl, setManualUrl] = useState('');
  const [manualSourceName, setManualSourceName] = useState('');
  const [manualSourceType, setManualSourceType] = useState<PublicOsintSourceType>('Government Website');
  const [manualSourceLayer, setManualSourceLayer] = useState<SourceOriginLayer>('Primary Source');
  const [manualCountryId, setManualCountryId] = useState('');
  const [manualPublishedAt, setManualPublishedAt] = useState(nowIstDate().slice(0, 10));
  const [manualOriginalText, setManualOriginalText] = useState('');
  const [manualInterpretation, setManualInterpretation] = useState('');
  const [manualReliability, setManualReliability] = useState<SourceReliability>('B');
  const [manualCredibility, setManualCredibility] = useState<InfoCredibility>('2');
  const [manualConfidence, setManualConfidence] = useState<ConfidenceRating>('High');
  const [manualError, setManualError] = useState<string | null>(null);

  // Filters state
  const [filters, setFilters] = useState<OsintSearchFilters>({
    country: 'All',
    subjectQuery: '',
    dateFrom: '',
    dateTo: '',
    sourceType: 'All',
    sourceLayer: 'All',
    confidence: 'All',
    processingStatus: 'All',
    hideDuplicates: false,
  });

  // Selected record for Inspector modal / view
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(osintRecords[0]?.id || null);
  const [translateTargetLang, setTranslateTargetLang] = useState('English');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Cross-source comparison selection state
  const [compareRecordIds, setCompareRecordIds] = useState<string[]>([]);

  const selectedRecord = useMemo(
    () => osintRecords.find((r) => r.id === selectedRecordId) || osintRecords[0] || null,
    [osintRecords, selectedRecordId]
  );

  const filteredRecords = useMemo(
    () => filterOsintRecords(osintRecords, filters),
    [osintRecords, filters]
  );

  const timelineItems = useMemo(
    () => buildChronologicalTimeline(filteredRecords, 'desc'),
    [filteredRecords]
  );

  const selectedCompareRecords = useMemo(
    () => osintRecords.filter((r) => compareRecordIds.includes(r.id)),
    [osintRecords, compareRecordIds]
  );

  const crossComparisonResult = useMemo(
    () => compareOsintRecords(selectedCompareRecords.length >= 2 ? selectedCompareRecords : filteredRecords.slice(0, 4)),
    [selectedCompareRecords, filteredRecords]
  );

  const countryOptions = useMemo(
    () => countries.map((c) => ({ id: c.id, label: c.name })),
    [countries]
  );

  const [catalogCategory, setCatalogCategory] = useState<'All' | PublicOsintSourceType>('All');
  const filteredCatalog = useMemo(
    () =>
      catalogCategory === 'All'
        ? LAWFUL_PUBLIC_SOURCE_CATALOG
        : LAWFUL_PUBLIC_SOURCE_CATALOG.filter((s) => s.sourceType === catalogCategory),
    [catalogCategory]
  );

  const manualDupCheck = useMemo(
    () =>
      detectDuplicateOsintRecord(
        { sourceUrl: manualUrl, title: manualTitle, originalText: manualOriginalText },
        osintRecords
      ),
    [manualUrl, manualTitle, manualOriginalText, osintRecords]
  );

  const handleRunDiscover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (discoverQuery.trim().length < 2) {
      setDiscoverError('Enter at least 2 characters for discovery search.');
      return;
    }
    setDiscoverLoading(true);
    setDiscoverError(null);
    setDiscoverWarnings([]);
    try {
      const selectedCountry = countries.find((c) => c.id === discoverCountryId);
      const res = await discoverPublicOsintApi({
        query: discoverQuery.trim(),
        providerId: discoverProvider,
        countryName: selectedCountry?.name,
        limit: 8,
      });
      setDiscoverHits(res.hits || []);
      setDiscoverWarnings(res.warnings || []);
      if ((res.hits || []).length === 0) {
        setDiscoverError('No matching public items found for this query.');
      }
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Discovery API request failed.');
    } finally {
      setDiscoverLoading(false);
    }
  };

  const handleRunFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fetchUrl.trim()) {
      setFetchError('Enter a public URL to fetch.');
      return;
    }
    setFetchLoading(true);
    setFetchError(null);
    setFetchedPayload(null);
    try {
      const res = await fetchPublicOsintUrlApi({
        url: fetchUrl.trim(),
        respectRobots,
      });
      setFetchedPayload(res);
      onNotify('Successfully inspected URL compliance & extracted public payload.');
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'URL collection request failed.');
    } finally {
      setFetchLoading(false);
    }
  };

  const ingestCandidateRecord = (candidate: {
    title: string;
    sourceUrl: string;
    sourceName: string;
    sourceType: PublicOsintSourceType;
    sourceLayer: SourceOriginLayer;
    countryId?: string;
    publishedAt?: string;
    originalText: string;
    language?: string;
    robotsStatus: RobotsPolicyStatus;
    complianceNote: string;
    processingStatus: OsintProcessingStatus;
  }) => {
    const cLabel = countries.find((c) => c.id === (candidate.countryId || discoverCountryId))?.name || 'Global / Multilateral';
    const newId = `osint-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const record: PublicOsintRecord = {
      id: newId,
      title: candidate.title || 'Untitled Public Record',
      sourceUrl: candidate.sourceUrl,
      canonicalUrl: candidate.sourceUrl,
      sourceName: candidate.sourceName || 'Permitted Public Portal',
      sourceType: candidate.sourceType,
      sourceLayer: candidate.sourceLayer,
      countryId: candidate.countryId || discoverCountryId || undefined,
      countryLabel: cLabel,
      subjectTags: ['Public Source', candidate.sourceType],
      publishedAt: candidate.publishedAt || nowIstDate().slice(0, 10),
      collectedAt: nowIstDate(),
      language: candidate.language || 'en',
      originalText: candidate.originalText,
      analystInterpretation: 'Collected via lawful public-source ingestion pipeline. Pending review.',
      processingStatus: candidate.processingStatus,
      robotsStatus: candidate.robotsStatus,
      complianceNote: candidate.complianceNote,
      reliability: candidate.sourceLayer === 'Primary Source' ? 'A' : 'B',
      credibility: candidate.sourceLayer === 'Primary Source' ? '1' : '2',
      confidence: 'High',
      contentHash: candidate.originalText.slice(0, 64),
      extractedEntities: [],
      extractedEvents: [],
      linkedCaseId: activeCaseId || undefined,
    };

    const dup = detectDuplicateOsintRecord(record, osintRecords);
    if (dup.isDuplicate) {
      record.duplicateOfId = dup.matchId;
      onNotify(`Duplicate flagged: matches ${dup.matchId} (${dup.reason})`);
    }

    onSaveOsintRecord(record);
    setSelectedRecordId(newId);
    onNotify(`Successfully logged public record: "${record.title.slice(0, 40)}..."`);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualOriginalText.trim()) {
      setManualError('Title and Verbatim Source Text are required.');
      return;
    }
    setManualError(null);
    const cLabel = countries.find((c) => c.id === manualCountryId)?.name || 'Global / Multilateral';
    const newId = `osint-man-${Date.now().toString(36)}`;
    const rec: PublicOsintRecord = {
      id: newId,
      title: manualTitle.trim(),
      sourceUrl: manualUrl.trim() || 'https://permitted-source.local',
      canonicalUrl: manualUrl.trim() || 'https://permitted-source.local',
      sourceName: manualSourceName.trim() || 'Verified Portal Excerpt',
      sourceType: manualSourceType,
      sourceLayer: manualSourceLayer,
      countryId: manualCountryId || undefined,
      countryLabel: cLabel,
      subjectTags: ['Manual Excerpt', manualSourceType],
      publishedAt: manualPublishedAt,
      collectedAt: nowIstDate(),
      language: 'en',
      originalText: manualOriginalText.trim(),
      analystInterpretation: manualInterpretation.trim() || 'Analyst manual entry logged.',
      processingStatus: 'Verified',
      robotsStatus: 'Manual Public Excerpt',
      complianceNote: 'Lawful manual excerpt entry complying with source terms.',
      reliability: manualReliability,
      credibility: manualCredibility,
      confidence: manualConfidence,
      contentHash: manualOriginalText.slice(0, 64),
      extractedEntities: [],
      extractedEvents: [],
      linkedCaseId: activeCaseId || undefined,
      humanVerifiedBy: 'Analyst',
      humanVerifiedAt: nowIstDate(),
    };

    if (manualDupCheck.isDuplicate) {
      rec.duplicateOfId = manualDupCheck.matchId;
    }

    onSaveOsintRecord(rec);
    setSelectedRecordId(newId);
    setManualTitle('');
    setManualOriginalText('');
    setManualInterpretation('');
    setManualUrl('');
    onNotify('Recorded manual public-source excerpt.');
  };

  const handleAiExtract = async (rec: PublicOsintRecord) => {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await extractOsintEntitiesEventsAi({
        title: rec.title,
        originalText: rec.originalText,
        sourceUrl: rec.sourceUrl,
        publishedAt: rec.publishedAt,
      });
      const updated: PublicOsintRecord = {
        ...rec,
        language: res.detectedLanguage || rec.language,
        extractedEntities: res.entities.map((e, idx) => ({
          id: `ent-${idx}-${Date.now().toString(36)}`,
          name: e.name,
          type: e.type,
          role: e.role,
        })),
        extractedEvents: res.events.map((ev, idx) => ({
          id: `ev-${idx}-${Date.now().toString(36)}`,
          date: ev.date,
          title: ev.title,
          category: ev.category,
          description: ev.description,
          location: ev.location,
        })),
        analystInterpretation: res.analystDraftInterpretation
          ? `${rec.analystInterpretation}\n\n[AI Draft Entity/Event Extraction]: ${res.analystDraftInterpretation}`
          : rec.analystInterpretation,
        processingStatus: 'Entities Extracted',
        aiDraftMeta: {
          isAiDraft: true,
          aiModel: res.aiModel,
          generatedAt: res.generatedAt,
          reviewStatus: 'Pending Human Review',
        },
      };
      onSaveOsintRecord(updated);
      onNotify('Extracted entities & chronological events (AI draft pending review).');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Extraction AI request failed.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAiTranslate = async (rec: PublicOsintRecord) => {
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await translateOsintRecordAi({
        title: rec.title,
        originalText: rec.originalText,
        targetLanguage: translateTargetLang,
      });
      const updated: PublicOsintRecord = {
        ...rec,
        translatedText: res.translatedText,
        translatedLanguage: res.targetLanguage,
        processingStatus: 'Translated',
        aiDraftMeta: {
          isAiDraft: true,
          aiModel: res.aiModel,
          generatedAt: res.generatedAt,
          reviewStatus: 'Pending Human Review',
        },
      };
      onSaveOsintRecord(updated);
      onNotify(`Translated source text into ${res.targetLanguage} (AI draft).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Translation API request failed.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compliance & Provenance Charter */}
      <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-slate-700">
          <ShieldCheck className="h-4 w-4 text-[#0F4C5C] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <span className="font-semibold text-slate-900">Lawful Public-Source Collection Charter:</span>{' '}
            Enforces <span className="font-mono text-[11px]">robots.txt</span> &amp;{' '}
            <span className="font-mono text-[11px]">noindex</span> rules, blocks internal/authenticated URLs,
            attributes source provenance, separates <span className="font-semibold">Primary Sources</span>,{' '}
            <span className="font-semibold">Secondary Reporting</span>, and{' '}
            <span className="font-semibold">Analyst Interpretation</span>, and marks AI extraction/translation as drafts.
          </p>
        </div>
        <div className="flex items-center gap-4 shrink-0 text-[11px] font-mono text-slate-600 tabular-nums">
          <span>{osintRecords.length} records</span>
          <span>·</span>
          <span>{osintRecords.filter((r) => r.sourceLayer === 'Primary Source').length} primary</span>
          <span>·</span>
          <span>{osintRecords.filter((r) => r.duplicateOfId).length} duplicates flagged</span>
        </div>
      </div>

      {/* Collection Workbench */}
      <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-[#E2E6EA] pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Public-Source Collection &amp; Discovery
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Query permitted public APIs, collect RSS/Atom feeds or public pages with robots.txt checks, or log verified portal excerpts.
            </p>
          </div>
          <div className="flex flex-wrap lg:flex-nowrap shrink-0 gap-1.5">
            {(
              [
                { id: 'discover', label: 'Source Discovery', icon: Search },
                { id: 'fetch', label: 'URL / RSS Collect', icon: Rss },
                { id: 'manual', label: 'Manual Excerpt', icon: Plus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setCollectorMode(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  collectorMode === id
                    ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                    : 'bg-white text-slate-700 border-[#E2E6EA] hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Mode 1: Open Source Discovery + Directory */}
        {collectorMode === 'discover' && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleRunDiscover(e)} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={discoverQuery}
                onChange={(e) => setDiscoverQuery(e.target.value)}
                aria-label="Public OSINT search query"
                placeholder="Search e.g. semiconductor export controls, port tariff, grid subsidy..."
                className="sm:col-span-5 text-xs border border-[#E2E6EA] rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
              <select
                value={discoverProvider}
                onChange={(e) => setDiscoverProvider(e.target.value)}
                aria-label="Public repository provider"
                className="sm:col-span-3 text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
              >
                {DISCOVERY_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <select
                value={discoverCountryId}
                onChange={(e) => setDiscoverCountryId(e.target.value)}
                aria-label="Country scope for discovery"
                className="sm:col-span-2 text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
              >
                <option value="">All Regions</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={discoverLoading}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium"
              >
                {discoverLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                {discoverLoading ? 'Searching...' : 'Search Public APIs'}
              </button>
            </form>

            {discoverError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {discoverError}
              </div>
            )}

            {discoverWarnings.length > 0 && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                <span className="font-semibold">Upstream availability notices:</span>{' '}
                {discoverWarnings.join(' · ')}
              </div>
            )}

            {discoverHits.length > 0 && (
              <div className="border border-[#E2E6EA] rounded-md divide-y divide-[#E2E6EA] max-h-72 overflow-y-auto">
                {discoverHits.map((hit, idx) => {
                  const dup = detectDuplicateOsintRecord(
                    { sourceUrl: hit.sourceUrl, title: hit.title, originalText: hit.snippet },
                    osintRecords
                  );
                  return (
                    <div key={`${hit.sourceUrl}-${idx}`} className="p-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-500">
                          <span className="text-[#0F4C5C] font-semibold">{hit.sourceLayer}</span>
                          <span>·</span>
                          <span>{hit.sourceType}</span>
                          <span>·</span>
                          <span>{hit.publishedAt || 'Date unrecorded'}</span>
                          <span>·</span>
                          <span className="truncate max-w-[220px]">{hit.sourceName}</span>
                        </div>
                        <a
                          href={hit.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-slate-900 hover:text-[#0F4C5C] inline-flex items-center gap-1"
                        >
                          {hit.title}
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        <p className="text-xs text-slate-600 line-clamp-2">{hit.snippet}</p>
                        {dup.isDuplicate && (
                          <p className="text-[11px] text-amber-700 font-medium">
                            Duplicate check: matches {dup.matchId} ({dup.reason})
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          ingestCandidateRecord({
                            title: hit.title,
                            sourceUrl: hit.sourceUrl,
                            sourceName: hit.sourceName,
                            sourceType: hit.sourceType,
                            sourceLayer: hit.sourceLayer,
                            countryId: discoverCountryId,
                            publishedAt: hit.publishedAt,
                            originalText: hit.snippet,
                            language: hit.language,
                            robotsStatus: 'Permitted',
                            complianceNote: hit.complianceNote,
                            processingStatus: 'Collected',
                          })
                        }
                        className="shrink-0 px-3 py-1.5 rounded-md border border-[#0F4C5C] text-[#0F4C5C] hover:bg-[#0F4C5C] hover:text-white text-xs font-medium transition-colors"
                      >
                        {dup.isDuplicate ? 'Log Copy' : 'Collect Record'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Permitted Public-Source Registry Directory */}
            <div className="pt-2 border-t border-[#E2E6EA] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-800">
                  Permitted Public-Source Directory ({filteredCatalog.length})
                </p>
                <select
                  value={catalogCategory}
                  onChange={(e) => setCatalogCategory(e.target.value as 'All' | PublicOsintSourceType)}
                  aria-label="Filter source directory by category"
                  className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1"
                >
                  <option value="All">All Categories</option>
                  {PUBLIC_SOURCE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredCatalog.slice(0, 6).map((src) => (
                  <div key={src.id} className="border border-[#E2E6EA] rounded-md p-3 flex flex-col justify-between gap-2 bg-[#FCFDFE]">
                    <div className="space-y-1">
                      <p className="text-[11px] font-mono text-slate-500">
                        {src.sourceType} · {src.jurisdiction}
                      </p>
                      <p className="text-xs font-semibold text-slate-900">{src.name}</p>
                      <p className="text-[11px] text-slate-600 leading-snug">{src.complianceNote}</p>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-[#F1F5F9] text-[11px]">
                      {src.discoverProviderId ? (
                        <button
                          type="button"
                          onClick={() => setDiscoverProvider(src.discoverProviderId!)}
                          className="text-[#0F4C5C] font-medium hover:underline"
                        >
                          Use in search
                        </button>
                      ) : src.feedUrl ? (
                        <button
                          type="button"
                          onClick={() => setFetchUrl(src.feedUrl!)}
                          className="text-[#0F4C5C] font-medium hover:underline"
                        >
                          Load RSS feed URL
                        </button>
                      ) : (
                        <span className="text-slate-400">Portal reference</span>
                      )}
                      <a
                        href={src.baseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                      >
                        Portal <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Mode 2: URL & RSS Feed Collector */}
        {collectorMode === 'fetch' && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleRunFetch(e)} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={fetchUrl}
                  onChange={(e) => setFetchUrl(e.target.value)}
                  aria-label="Public URL or RSS feed"
                  placeholder="https://www.gov.uk/government/publications/... or RSS/Atom XML feed URL"
                  className="flex-1 text-xs border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <button
                  type="submit"
                  disabled={fetchLoading}
                  className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  {fetchLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Globe className="h-3.5 w-3.5" />}
                  {fetchLoading ? 'Inspecting...' : 'Collect & Inspect URL'}
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  id="respect-robots"
                  checked={respectRobots}
                  onChange={(e) => setRespectRobots(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F4C5C]"
                />
                <label htmlFor="respect-robots">
                  Strictly respect <span className="font-mono">robots.txt</span> preflight checks and declination rules
                </label>
              </div>
            </form>

            {fetchError && (
              <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {fetchError}
              </div>
            )}

            {fetchedPayload && fetchedPayload.kind === 'document' && (
              <div className="border border-[#E2E6EA] rounded-md p-4 space-y-3 bg-[#FCFDFE]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6EA] pb-2 text-[11px] font-mono text-slate-500">
                  <span className="text-[#0F4C5C] font-semibold">Document Inspection Passed</span>
                  <span>Robots: {fetchedPayload.robotsStatus}</span>
                  <span>Collected: {fetchedPayload.collectedAt}</span>
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900">{fetchedPayload.title}</h3>
                  <p className="text-[11px] text-slate-500">
                    Author / Source: {fetchedPayload.author} · Published: {fetchedPayload.publishedAt || 'Unrecorded'}
                  </p>
                </div>
                <div className="bg-white border border-[#E2E6EA] rounded p-3 max-h-48 overflow-y-auto text-xs font-mono text-slate-700 whitespace-pre-wrap">
                  {fetchedPayload.originalText}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    ingestCandidateRecord({
                      title: fetchedPayload.title,
                      sourceUrl: fetchedPayload.sourceUrl,
                      sourceName: fetchedPayload.author || 'Permitted Public Portal',
                      sourceType: 'Government Website',
                      sourceLayer: 'Primary Source',
                      publishedAt: fetchedPayload.publishedAt,
                      originalText: fetchedPayload.originalText,
                      language: fetchedPayload.language,
                      robotsStatus: fetchedPayload.robotsStatus,
                      complianceNote: fetchedPayload.complianceNote,
                      processingStatus: 'Collected',
                    })
                  }
                  className="px-3 py-1.5 rounded-md bg-[#0F4C5C] text-white text-xs font-medium hover:bg-[#0A3642]"
                >
                  Log Document into Repository
                </button>
              </div>
            )}

            {fetchedPayload && fetchedPayload.kind === 'feed' && (
              <div className="border border-[#E2E6EA] rounded-md p-4 space-y-3 bg-[#FCFDFE]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E6EA] pb-2 text-[11px] font-mono text-slate-500">
                  <span className="text-[#0F4C5C] font-semibold">
                    {fetchedPayload.feedType.toUpperCase()} Feed: {fetchedPayload.feedTitle}
                  </span>
                  <span>{fetchedPayload.items?.length || 0} syndication items</span>
                </div>
                <div className="border border-[#E2E6EA] rounded divide-y divide-[#E2E6EA] max-h-60 overflow-y-auto bg-white">
                  {(fetchedPayload.items || []).map((item: any, idx: number) => (
                    <div key={idx} className="p-2.5 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-[11px] font-mono text-slate-500">{item.publishedAt || 'Date unrecorded'}</p>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-slate-900 hover:text-[#0F4C5C] inline-flex items-center gap-1"
                        >
                          {item.title}
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        <p className="text-slate-600 line-clamp-1">{item.summary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          ingestCandidateRecord({
                            title: item.title,
                            sourceUrl: item.url,
                            sourceName: fetchedPayload.feedTitle || 'RSS Feed',
                            sourceType: 'Public News Feed',
                            sourceLayer: 'Secondary Reporting',
                            publishedAt: item.publishedAt,
                            originalText: item.summary || item.title,
                            robotsStatus: fetchedPayload.robotsStatus,
                            complianceNote: fetchedPayload.complianceNote,
                            processingStatus: 'Collected',
                          })
                        }
                        className="shrink-0 px-2.5 py-1 rounded border border-[#0F4C5C] text-[#0F4C5C] hover:bg-[#0F4C5C] hover:text-white text-[11px]"
                      >
                        Collect
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 3: Manual Compliant Excerpt */}
        {collectorMode === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Record Title *</label>
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="Official decree or publication title..."
                  className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Source URL / Canonical Reference</label>
                <input
                  type="url"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full text-xs font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Publisher / Source Name</label>
                <input
                  type="text"
                  value={manualSourceName}
                  onChange={(e) => setManualSourceName(e.target.value)}
                  placeholder="e.g. Ministry of Commerce"
                  className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <select
                value={manualSourceType}
                onChange={(e) => setManualSourceType(e.target.value as PublicOsintSourceType)}
                aria-label="Source type"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                {PUBLIC_SOURCE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={manualSourceLayer}
                onChange={(e) => setManualSourceLayer(e.target.value as SourceOriginLayer)}
                aria-label="Source provenance layer"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                {SOURCE_ORIGIN_LAYERS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <select
                value={manualCountryId}
                onChange={(e) => setManualCountryId(e.target.value)}
                aria-label="Country jurisdiction"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                <option value="">Global / Multilateral</option>
                {countryOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={manualReliability}
                onChange={(e) => setManualReliability(e.target.value as SourceReliability)}
                aria-label="Source reliability grade"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                {(['A', 'B', 'C', 'D', 'E', 'F'] as SourceReliability[]).map((r) => (
                  <option key={r} value={r}>
                    Reliability {r}
                  </option>
                ))}
              </select>
              <select
                value={manualCredibility}
                onChange={(e) => setManualCredibility(e.target.value as InfoCredibility)}
                aria-label="Information credibility grade"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                {(['1', '2', '3', '4', '5', '6'] as InfoCredibility[]).map((c) => (
                  <option key={c} value={c}>
                    Credibility {c}
                  </option>
                ))}
              </select>
              <select
                value={manualConfidence}
                onChange={(e) => setManualConfidence(e.target.value as ConfidenceRating)}
                aria-label="Confidence rating"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
              >
                {(['High', 'Moderate', 'Low'] as ConfidenceRating[]).map((cf) => (
                  <option key={cf} value={cf}>
                    {cf} Confidence
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Verbatim Original Source Text
                </label>
                <textarea
                  rows={4}
                  value={manualOriginalText}
                  onChange={(e) => setManualOriginalText(e.target.value)}
                  placeholder="Paste verbatim public text, disclosure table summary, or official statement without alteration..."
                  className="w-full text-xs border border-[#E2E6EA] rounded-md p-2.5"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Analyst Interpretation (Strictly Separated from Source Text)
                </label>
                <textarea
                  rows={4}
                  value={manualInterpretation}
                  onChange={(e) => setManualInterpretation(e.target.value)}
                  placeholder="Record analyst caveats, corroborated context, and hypothesis relevance..."
                  className="w-full text-xs border border-[#E2E6EA] rounded-md p-2.5"
                />
              </div>
            </div>

            {manualDupCheck?.isDuplicate && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Deduplication notice: matches <span className="font-mono">{manualDupCheck.matchId}</span> — {manualDupCheck.reason}.
              </div>
            )}

            {manualError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                {manualError}
              </p>
            )}

            <button
              type="submit"
              className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              Record Public-Source Item
            </button>
          </form>
        )}
      </div>

      {/* Multi-Dimensional Filter Bar & Sub-View Switcher */}
      <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E6EA]">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'repository', label: `Repository & Provenance (${filteredRecords.length})`, icon: FileText },
                { id: 'timeline', label: `Constructed Timeline (${timelineItems.length})`, icon: CalendarClock },
                { id: 'compare', label: `Cross-Source Comparison (${selectedCompareRecords.length})`, icon: GitCompare },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubView(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                  subView === id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-[#E2E6EA] hover:bg-slate-50'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={Boolean(filters.hideDuplicates)}
              onChange={(e) => setFilters((f) => ({ ...f, hideDuplicates: e.target.checked }))}
              className="rounded border-slate-300 text-[#0F4C5C]"
            />
            Hide deduplicated copies
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
          <input
            type="text"
            value={filters.subjectQuery}
            onChange={(e) => setFilters((f) => ({ ...f, subjectQuery: e.target.value }))}
            aria-label="Filter by subject, ID, or entity"
            placeholder="Filter subject, ID, URL, entity..."
            className="lg:col-span-2 text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
          />
          <select
            value={filters.country}
            onChange={(e) => setFilters((f) => ({ ...f, country: e.target.value }))}
            aria-label="Filter by country"
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
          >
            <option value="All">All Countries</option>
            {countryOptions.map((opt) => (
              <option key={opt.id} value={opt.label}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            value={filters.sourceType}
            onChange={(e) => setFilters((f) => ({ ...f, sourceType: e.target.value as OsintSearchFilters['sourceType'] }))}
            aria-label="Filter by source type"
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
          >
            <option value="All">All Source Types</option>
            {PUBLIC_SOURCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            value={filters.sourceLayer}
            onChange={(e) => setFilters((f) => ({ ...f, sourceLayer: e.target.value as OsintSearchFilters['sourceLayer'] }))}
            aria-label="Filter by primary vs secondary layer"
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
          >
            <option value="All">All Provenance Tiers</option>
            {SOURCE_ORIGIN_LAYERS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select
            value={filters.confidence}
            onChange={(e) => setFilters((f) => ({ ...f, confidence: e.target.value as OsintSearchFilters['confidence'] }))}
            aria-label="Filter by confidence"
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
          >
            <option value="All">All Confidence</option>
            <option value="High">High</option>
            <option value="Moderate">Moderate</option>
            <option value="Low">Low</option>
          </select>
          <select
            value={filters.processingStatus}
            onChange={(e) =>
              setFilters((f) => ({ ...f, processingStatus: e.target.value as OsintSearchFilters['processingStatus'] }))
            }
            aria-label="Filter by processing status"
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
          >
            <option value="All">All Statuses</option>
            {OSINT_PROCESSING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">From:</span>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
              aria-label="Filter publication date from"
              className="text-xs font-mono border border-[#E2E6EA] rounded px-2 py-1"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">To:</span>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
              aria-label="Filter publication date to"
              className="text-xs font-mono border border-[#E2E6EA] rounded px-2 py-1"
            />
          </div>
          {(filters.subjectQuery || filters.country !== 'All' || filters.sourceType !== 'All' || filters.sourceLayer !== 'All' || filters.confidence !== 'All' || filters.processingStatus !== 'All' || filters.dateFrom || filters.dateTo) && (
            <button
              type="button"
              onClick={() =>
                setFilters({
                  country: 'All',
                  subjectQuery: '',
                  dateFrom: '',
                  dateTo: '',
                  sourceType: 'All',
                  sourceLayer: 'All',
                  confidence: 'All',
                  processingStatus: 'All',
                  hideDuplicates: false,
                })
              }
              className="text-[#0F4C5C] hover:underline font-medium"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Sub-View 1: Repository & Detailed Provenance Inspector */}
      {subView === 'repository' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Record List */}
          <div className="lg:col-span-5 bg-white border border-[#E2E6EA] rounded-lg divide-y divide-[#E2E6EA] max-h-[750px] overflow-y-auto">
            {filteredRecords.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No collected public-source records match current filters.
              </div>
            ) : (
              filteredRecords.map((rec) => {
                const isSelected = selectedRecord?.id === rec.id;
                return (
                  <div
                    key={rec.id}
                    onClick={() => setSelectedRecordId(rec.id)}
                    className={`p-3.5 cursor-pointer transition-colors text-xs space-y-1.5 ${
                      isSelected ? 'bg-teal-50/60 border-l-4 border-l-[#0F4C5C]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                      <span className="font-semibold text-[#0F4C5C]">{rec.sourceLayer}</span>
                      <span>{rec.publishedAt || rec.collectedAt.slice(0, 10)}</span>
                    </div>
                    <p className="font-semibold text-slate-900 line-clamp-2">{rec.title}</p>
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                      <span className="bg-slate-100 px-1.5 py-0.5 rounded">{rec.sourceType}</span>
                      <span>·</span>
                      <span className="truncate max-w-[160px]">{rec.sourceName}</span>
                      {rec.duplicateOfId && (
                        <span className="bg-amber-100 text-amber-800 px-1 py-0.5 rounded font-mono text-[10px]">
                          Duplicate
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Inspector Detail Pane */}
          <div className="lg:col-span-7 bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-5">
            {!selectedRecord ? (
              <div className="p-12 text-center text-xs text-slate-500">Select a record from the repository to inspect provenance.</div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E6EA] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 mb-1">
                      <span className="px-2 py-0.5 rounded bg-[#0F4C5C] text-white font-medium">{selectedRecord.sourceLayer}</span>
                      <span>{selectedRecord.sourceType}</span>
                      <span>· ID: {selectedRecord.id}</span>
                    </div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 leading-snug">
                      {selectedRecord.title}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDeleteOsintRecord(selectedRecord.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      title="Delete Record"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono bg-slate-50 p-2.5 rounded border border-[#E2E6EA]">
                  <div>
                    <span className="text-slate-500 block">Published</span>
                    <span className="font-semibold text-slate-800">{selectedRecord.publishedAt || 'Unrecorded'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Collected (IST)</span>
                    <span className="font-semibold text-slate-800">{selectedRecord.collectedAt}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Robots Policy</span>
                    <span className="font-semibold text-teal-800">{selectedRecord.robotsStatus}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Status</span>
                    <span className="font-semibold text-slate-800">{selectedRecord.processingStatus}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">Source URL / Canonical Link</span>
                    <a
                      href={selectedRecord.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#0F4C5C] font-medium hover:underline inline-flex items-center gap-1"
                    >
                      Open Link <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <p className="text-xs font-mono text-slate-600 truncate bg-slate-50 p-2 rounded border border-[#E2E6EA]">
                    {selectedRecord.sourceUrl}
                  </p>
                </div>

                {/* AI Actions Bar */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E6EA]">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => void handleAiExtract(selectedRecord)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C5C] text-white text-xs font-medium hover:bg-[#0A3642] disabled:opacity-60"
                  >
                    {actionLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                    Extract Entities &amp; Events (AI)
                  </button>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={translateTargetLang}
                      onChange={(e) => setTranslateTargetLang(e.target.value)}
                      aria-label="Target language for translation"
                      className="text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                    >
                      <option value="English">English</option>
                      <option value="Hindi">Hindi</option>
                      <option value="French">French</option>
                      <option value="German">German</option>
                      <option value="Mandarin">Mandarin</option>
                      <option value="Arabic">Arabic</option>
                    </select>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleAiTranslate(selectedRecord)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#0F4C5C] text-[#0F4C5C] hover:bg-teal-50 text-xs font-medium"
                    >
                      <Languages className="h-3.5 w-3.5" />
                      Translate
                    </button>
                  </div>
                  {onSendToInvestigation && (
                    <button
                      type="button"
                      onClick={() => onSendToInvestigation(selectedRecord)}
                      className="px-3 py-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-medium"
                    >
                      Send to Evidence Engine
                    </button>
                  )}
                </div>

                {actionError && (
                  <div role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                    {actionError}
                  </div>
                )}

                {selectedRecord.aiDraftMeta && (
                  <AiDraftNotice meta={selectedRecord.aiDraftMeta} />
                )}

                {/* Tabbed Content Sections: Original Text / Translation / Entities & Events / Analyst Interpretation */}
                <div className="space-y-4 pt-2">
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-slate-800">Verbatim Original Source Text</h4>
                    <div className="bg-slate-50 border border-[#E2E6EA] rounded p-3 text-xs font-mono text-slate-800 max-h-48 overflow-y-auto whitespace-pre-wrap">
                      {selectedRecord.originalText}
                    </div>
                  </div>

                  {selectedRecord.translatedText && (
                    <div className="space-y-1">
                      <h4 className="text-xs font-semibold text-slate-800">
                        Translated Text ({selectedRecord.translatedLanguage || 'English'})
                      </h4>
                      <div className="bg-teal-50/55 border border-teal-200 rounded p-3 text-xs font-mono text-slate-800 max-h-48 overflow-y-auto whitespace-pre-wrap">
                        {selectedRecord.translatedText}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="border border-[#E2E6EA] rounded p-3 space-y-2 bg-[#FCFDFE]">
                      <p className="text-xs font-semibold text-slate-800">
                        Extracted Entities ({selectedRecord.extractedEntities.length})
                      </p>
                      {selectedRecord.extractedEntities.length === 0 ? (
                        <p className="text-[11px] text-slate-400">No entities extracted yet. Click "Extract Entities & Events".</p>
                      ) : (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto">
                          {selectedRecord.extractedEntities.map((ent) => (
                            <div key={ent.id} className="text-[11px] bg-white border border-[#E2E6EA] rounded p-1.5 flex items-center justify-between">
                              <span className="font-semibold text-slate-900">{ent.name}</span>
                              <span className="font-mono text-slate-500">{ent.type}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border border-[#E2E6EA] rounded p-3 space-y-2 bg-[#FCFDFE]">
                      <p className="text-xs font-semibold text-slate-800">
                        Chronological Events ({selectedRecord.extractedEvents.length})
                      </p>
                      {selectedRecord.extractedEvents.length === 0 ? (
                        <p className="text-[11px] text-slate-400">No dated events indexed yet.</p>
                      ) : (
                        <div className="space-y-1.5 max-h-36 overflow-y-auto">
                          {selectedRecord.extractedEvents.map((ev) => (
                            <div key={ev.id} className="text-[11px] bg-white border border-[#E2E6EA] rounded p-1.5 space-y-0.5">
                              <div className="font-mono text-slate-500">{ev.date} · {ev.category}</div>
                              <div className="font-semibold text-slate-900">{ev.title}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-slate-800">Analyst Interpretation (Strictly Separated)</h4>
                    <textarea
                      rows={3}
                      value={selectedRecord.analystInterpretation}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        const updated: PublicOsintRecord = { ...selectedRecord, analystInterpretation: nextVal };
                        onSaveOsintRecord(updated);
                      }}
                      placeholder="Add analyst notes or hypothesis caveats..."
                      className="w-full text-xs border border-[#E2E6EA] rounded p-2.5"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-View 2: Constructed Timeline */}
      {subView === 'timeline' && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Constructed Chronological Timeline ({timelineItems.length} items)
              </h3>
              <p className="text-xs text-slate-500">
                Chronological sequence compiled from published records and extracted events.
              </p>
            </div>
          </div>

          {timelineItems.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500">No chronological timeline items available.</div>
          ) : (
            <div className="relative pl-6 border-l-2 border-[#0F4C5C]/30 space-y-6">
              {timelineItems.map((item) => (
                <div key={item.id} className="relative space-y-1">
                  <div className="absolute -left-[31px] top-0.5 w-4 h-4 rounded-full bg-[#0F4C5C] border-2 border-white" />
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500">
                    <span className="font-bold text-[#0F4C5C]">{item.date}</span>
                    <span>·</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{item.category}</span>
                    <span>·</span>
                    <span>{item.sourceLayer}</span>
                  </div>
                  <h4 className="text-xs font-semibold text-slate-900">{item.title}</h4>
                  <p className="text-xs text-slate-600">{item.description}</p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Source: {item.sourceName} ({item.recordTitle})
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sub-View 3: Cross-Source Comparison */}
      {subView === 'compare' && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EA] pb-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Cross-Source Provenance Comparison
              </h3>
              <p className="text-xs text-slate-500">
                Compare primary sources vs secondary reporting, evaluate convergence, and detect corroboration gaps.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600">Comparing {selectedCompareRecords.length || filteredRecords.length} records</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded p-3 space-y-1">
              <span className="text-[11px] font-mono text-slate-500">Independent Sources</span>
              <p className="text-base font-bold text-slate-900">{crossComparisonResult.uniqueSources}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded p-3 space-y-1">
              <span className="text-[11px] font-mono text-slate-500">Primary Source Anchors</span>
              <p className="text-base font-bold text-emerald-800">{crossComparisonResult.primaryCount}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded p-3 space-y-1">
              <span className="text-[11px] font-mono text-slate-500">Secondary Reporting</span>
              <p className="text-base font-bold text-slate-800">{crossComparisonResult.secondaryCount}</p>
            </div>
            <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded p-3 space-y-1">
              <span className="text-[11px] font-mono text-slate-500">Publication Span</span>
              <p className="text-xs font-bold text-slate-800 mt-1">{crossComparisonResult.dateRangeLabel}</p>
            </div>
          </div>

          <div className="space-y-3 bg-teal-50/40 border border-teal-200 rounded p-4 text-xs text-slate-800">
            <h4 className="font-semibold text-teal-900">Corroboration Assessment</h4>
            <p className="leading-relaxed">{crossComparisonResult.corroborationAssessment}</p>
          </div>

          {crossComparisonResult.divergenceFlags.length > 0 && (
            <div className="space-y-2 bg-amber-50 border border-amber-200 rounded p-4 text-xs text-amber-900">
              <h4 className="font-semibold inline-flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 text-amber-600" /> Divergence &amp; Gaps Noted
              </h4>
              <ul className="list-disc pl-5 space-y-1">
                {crossComparisonResult.divergenceFlags.map((flag, idx) => (
                  <li key={idx}>{flag}</li>
                ))}
              </ul>
            </div>
          )}

          {crossComparisonResult.sharedEntities.length > 0 && (
            <div className="space-y-2 pt-2">
              <h4 className="text-xs font-semibold text-slate-800">Shared Entities Across Multiple Sources</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {crossComparisonResult.sharedEntities.map((ent, idx) => (
                  <div key={idx} className="border border-[#E2E6EA] rounded p-2.5 bg-slate-50 space-y-1 text-xs">
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>{ent.name}</span>
                      <span className="font-mono text-[10px] bg-white px-1.5 py-0.5 rounded border border-slate-200">
                        {ent.recordIds.length} sources
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      Publishers: {ent.sourceNames.join(', ')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
