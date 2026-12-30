import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileDown,
  Globe,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Newspaper,
  Pause,
  Play,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { IntelCase, NewsDispatch, NewsSourceLink } from '../types/intel';
import { TRANSLATION_LANGUAGES, translateTextAi } from '../utils/ai';
import { downloadReportPdf, type PdfReportSection } from '../utils/pdf';
import { formatIstDateTime, nowIstDate } from '../utils/time';
import {
  createSpeechPlayer,
  PLAYBACK_RATES,
  resolveSpeechLocale,
  type PlaybackRate,
  type SpeechPlayer,
  type SpeechPlayerState,
} from '../utils/speech';
import { InlineTranslateButton } from './InlineTranslateButton';
import { VoiceRecorderButton } from './VoiceRecorderButton';
import type { CommsHubContext } from './LiveCommsModal';
import { EditorialPhotoBanner } from './EditorialPhotoBanner';
import { LIVE_NEWS_TOPIC_DECK, getNewsTopicImage } from '../utils/editorialMedia';

interface LiveNewsViewProps {
  cases: IntelCase[];
  activeCaseId: string;
  dispatches: NewsDispatch[];
  onSaveDispatch: (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => void;
  onDeleteDispatch: (id: string) => void;
  onSendDispatchToInvestigation?: (dispatch: NewsDispatch) => void;
  onOpenComms?: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
}

interface TranslatedNewsEntry {
  targetCode: string;
  targetLabel: string;
  targetLocale: string;
  detectedLanguage: string;
  translatedTitle: string;
  translatedSummary: string;
}

interface SpeechRecognitionCtor {
  new (): {
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
    onerror: ((ev: { error: string }) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
  };
}

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  return (win.SpeechRecognition || win.webkitSpeechRecognition || null) as SpeechRecognitionCtor | null;
}

function extractHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '');
  } catch {
    return 'source';
  }
}

function formatIst(iso: string): string {
  if (!iso) return 'Unknown IST';
  return formatIstDateTime(iso);
}

const PRESET_TOPICS = [
  {
    label: 'Maritime Chokepoints',
    query: 'global container shipping chokepoints and rerouting updates',
    region: 'Global',
    focus: 'maritime & logistics',
  },
  {
    label: 'Rotterdam Freight',
    query: 'Port of Rotterdam container congestion and rail freight delays',
    region: 'Netherlands',
    focus: 'maritime & logistics',
  },
  {
    label: 'Subsea Cables',
    query: 'submarine internet cable maintenance and coastal resilience',
    region: 'Europe / Mediterranean',
    focus: 'cyber & telecom',
  },
  {
    label: 'Energy & Grid',
    query: 'energy grid resilience and industrial supply chain disruptions',
    region: 'Global',
    focus: 'infrastructure & energy',
  },
  {
    label: 'Sanctions & Trade',
    query: 'export controls tariffs and sovereign trade policy developments',
    region: 'Global',
    focus: 'regulatory & corporate',
  },
];

const FOCUS_OPTIONS = [
  { value: 'general', label: 'General briefing' },
  { value: 'maritime & logistics', label: 'Maritime & logistics' },
  { value: 'infrastructure & energy', label: 'Infrastructure & energy' },
  { value: 'regulatory & corporate', label: 'Regulatory & corporate' },
  { value: 'cyber & telecom', label: 'Cyber & telecom' },
];

export function LiveNewsView({
  cases,
  activeCaseId,
  dispatches,
  onSaveDispatch,
  onDeleteDispatch,
  onSendDispatchToInvestigation,
  onOpenComms,
  onNotify,
}: LiveNewsViewProps) {
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('');
  const [focus, setFocus] = useState('general');
  const [targetCaseId, setTargetCaseId] = useState(activeCaseId);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<{
    query: string;
    region: string;
    focus: string;
    summary: string;
    sources: NewsSourceLink[];
    notice?: string;
    generatedAt: string;
  } | null>(null);

  // Archive filters & expanded cards
  const [archiveSearch, setArchiveSearch] = useState('');
  const [archiveFocus, setArchiveFocus] = useState('all');
  const [archiveRegion, setArchiveRegion] = useState('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // News Desk Translation & Voice State
  const [newsLangCode, setNewsLangCode] = useState('hi');
  const [autoTranslateNews, setAutoTranslateNews] = useState(false);
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [batchTranslating, setBatchTranslating] = useState(false);
  const [showTranslatedView, setShowTranslatedView] = useState(true);
  const [translations, setTranslations] = useState<Record<string, TranslatedNewsEntry>>({});
  const [dictatingQuery, setDictatingQuery] = useState(false);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);

  // Shared Audio Playback for News Briefings
  const [speechRate, setSpeechRate] = useState<PlaybackRate>(1);
  const [speechState, setSpeechState] = useState<SpeechPlayerState>({
    status: 'idle',
    chunkIndex: 0,
    totalChunks: 0,
    activeId: null,
    activeText: '',
    usedFallbackVoice: false,
    error: null,
  });
  const playerRef = useRef<SpeechPlayer | null>(null);

  useEffect(() => {
    const player = createSpeechPlayer((next) => setSpeechState(next));
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
      recognitionRef.current?.stop();
    };
  }, []);

  const selectedLang =
    TRANSLATION_LANGUAGES.find((l) => l.code === newsLangCode) ?? TRANSLATION_LANGUAGES[0];

  const availableRegions = useMemo(() => {
    const set = new Set<string>();
    for (const d of dispatches) {
      set.add((d.region || 'Global').trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [dispatches]);

  const totalCitations = useMemo(
    () => dispatches.reduce((acc, d) => acc + d.sources.length, 0),
    [dispatches]
  );

  const filteredDispatches = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return dispatches.filter((d) => {
      if (archiveFocus !== 'all' && d.focus !== archiveFocus) return false;
      const reg = (d.region || 'Global').trim();
      if (archiveRegion !== 'all' && reg !== archiveRegion) return false;
      if (!q) return true;
      return (
        d.query.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q) ||
        reg.toLowerCase().includes(q) ||
        d.sources.some((s) => s.title.toLowerCase().includes(q))
      );
    });
  }, [dispatches, archiveSearch, archiveFocus, archiveRegion]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const translateNewsItem = async (
    key: string,
    title: string,
    summary: string,
    langCode = newsLangCode
  ): Promise<boolean> => {
    const lang = TRANSLATION_LANGUAGES.find((l) => l.code === langCode) ?? TRANSLATION_LANGUAGES[0];
    setTranslatingKey(key);
    try {
      const combined = `${title.trim()}\n<<<TITLE_SPLIT>>>\n${summary.trim()}`.slice(0, 14000);
      const res = await translateTextAi({
        text: combined,
        targetLanguage: lang.label,
      });
      const parts = res.translatedText.split('<<<TITLE_SPLIT>>>');
      const translatedTitle = parts.length > 1 ? parts[0].trim() : title;
      const translatedSummary =
        parts.length > 1 ? parts.slice(1).join('\n').trim() : res.translatedText.trim();
      setTranslations((prev) => ({
        ...prev,
        [key]: {
          targetCode: lang.code,
          targetLabel: res.targetLanguage || lang.label,
          targetLocale: lang.speechLocale,
          detectedLanguage: res.detectedLanguage,
          translatedTitle,
          translatedSummary,
        },
      }));
      return true;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'News translation failed.');
      return false;
    } finally {
      setTranslatingKey((curr) => (curr === key ? null : curr));
    }
  };

  const handleTranslateAllSaved = async () => {
    if (dispatches.length === 0) return;
    setBatchTranslating(true);
    setShowTranslatedView(true);
    let successCount = 0;
    try {
      for (const d of dispatches.slice(0, 8)) {
        const ok = await translateNewsItem(d.id, d.query, d.summary, newsLangCode);
        if (ok) successCount += 1;
      }
      if (successCount > 0) {
        onNotify(`Translated ${successCount} saved briefing(s) to ${selectedLang.label}.`);
      }
    } finally {
      setBatchTranslating(false);
    }
  };

  const toggleQueryDictation = () => {
    if (dictatingQuery) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
      setDictatingQuery(false);
      return;
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      onNotify('Voice input is not supported in this browser.');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = resolveSpeechLocale('auto');
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const last = ev.results[ev.results.length - 1];
        const spoken = last?.[0]?.transcript?.trim();
        if (spoken) setQuery(spoken);
      };
      rec.onerror = () => {
        setDictatingQuery(false);
        onNotify('Could not capture voice query. Check microphone permissions.');
      };
      rec.onend = () => {
        setDictatingQuery(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
      setDictatingQuery(true);
    } catch {
      setDictatingQuery(false);
      onNotify('Unable to start voice search.');
    }
  };

  const speakBriefing = (id: string, text: string, locale: string) => {
    playerRef.current?.play({ text, locale, rate: speechRate, id });
  };

  const runSweep = async (overrideQuery?: string, overrideRegion?: string, overrideFocus?: string) => {
    const q = (overrideQuery ?? query).trim();
    const r = (overrideRegion ?? region).trim();
    const f = overrideFocus ?? focus;
    if (q.length < 3) {
      setError('Enter a topic or search query of at least 3 characters.');
      return;
    }

    if (overrideQuery) setQuery(q);
    if (overrideRegion !== undefined) setRegion(r);
    if (overrideFocus) setFocus(f);

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/intel/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, region: r, focus: f }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data?.error || 'Unable to run live news sweep.');
        return;
      }
      setLatestResult(data);
      if (autoTranslateNews) {
        setShowTranslatedView(true);
        void translateNewsItem('__latest__', data.query, data.summary, newsLangCode);
      }
    } catch {
      setError('Network error reaching the news briefing service. Please retry.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveLatest = () => {
    if (!latestResult) return;
    onSaveDispatch({
      caseId: targetCaseId || undefined,
      query: latestResult.query,
      region: latestResult.region,
      focus: latestResult.focus,
      summary: latestResult.summary,
      sources: latestResult.sources,
      generatedAt: latestResult.generatedAt,
    });
    onNotify('Saved news briefing to case archive.');
  };

  const handleExportDispatchPdf = (item: {
    title: string;
    region: string;
    focus: string;
    generatedAt: string;
    summary: string;
    sources: NewsSourceLink[];
    caseCode?: string;
    translationNote?: string;
  }) => {
    const sections: PdfReportSection[] = [
      {
        heading: 'Dispatch Metadata',
        body: [
          `Region: ${item.region || 'Global'}`,
          `Analytical Lens: ${item.focus}`,
          `Timestamp: ${formatIst(item.generatedAt)}`,
          item.caseCode ? `Linked Case: ${item.caseCode}` : '',
          item.translationNote ? `Language: ${item.translationNote}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      },
      {
        heading: 'Briefing Summary',
        body: item.summary,
      },
      {
        heading: `Verified Source Citations (${item.sources.length})`,
        body:
          item.sources.length > 0
            ? item.sources.map((s, idx) => `${idx + 1}. ${s.title}\n   ${s.url}`).join('\n')
            : 'No direct web links were returned for this sweep.',
      },
    ];
    const slug = item.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 42);
    downloadReportPdf(
      `meridian-news-${slug || 'briefing'}.pdf`,
      item.title,
      sections,
      `Meridian Desk · Live OSINT News Briefing (${item.region || 'Global'})`
    );
    onNotify('Downloaded news briefing as PDF.');
  };

  const handleExportArchivePdf = () => {
    if (filteredDispatches.length === 0) return;
    const sections: PdfReportSection[] = [
      {
        heading: 'Archive Overview',
        body: `Dispatches Included: ${filteredDispatches.length}\nTotal Citations: ${filteredDispatches.reduce(
          (sum, d) => sum + d.sources.length,
          0
        )}\nRegions Covered: ${Array.from(
          new Set(filteredDispatches.map((d) => d.region || 'Global'))
        ).join(', ')}`,
      },
      ...filteredDispatches.map((d) => {
        const linkedCase = cases.find((c) => c.id === d.caseId);
        const tr = translations[d.id];
        const showTr = showTranslatedView && tr && tr.targetCode === newsLangCode;
        const sourceBlock =
          d.sources.length > 0
            ? `\n\nSources:\n${d.sources.map((s) => `- ${s.title} (${s.url})`).join('\n')}`
            : '';
        return {
          heading: `${showTr ? tr.translatedTitle : d.query} — ${d.region || 'Global'} (${formatIst(
            d.generatedAt
          )})`,
          body: `${linkedCase ? `[Case ${linkedCase.code}] ` : ''}[${d.focus}]\n${
            showTr ? tr.translatedSummary : d.summary
          }${sourceBlock}`,
        };
      }),
    ];
    downloadReportPdf(
      `meridian-news-archive-${nowIstDate()}.pdf`,
      'OSINT News & Briefing Desk Archive',
      sections,
      `Meridian Desk · Compiled Newsroom Digest (${filteredDispatches.length} Briefings)`
    );
    onNotify(`Downloaded archive of ${filteredDispatches.length} briefing(s) as PDF.`);
  };

  const latestTranslation = translations.__latest__;
  const showLatestTranslated =
    showTranslatedView && latestTranslation && latestTranslation.targetCode === newsLangCode;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Executive Newsroom Header */}
      <header className="bg-[#0B1220] text-white rounded-xl overflow-hidden border border-[#1E293B] desk-graticule">
        <div className="px-5 py-5 sm:px-7 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="font-mono text-[11px] tracking-wide text-teal-300/90">
              OSINT Newsroom · Wire Desk · Grounded Citations
            </p>
            <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-white">
              Live Open-Source Intelligence News
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Web-grounded reporting with cited primary links, multi-language translation, audio
              briefings, and print-ready PDF distribution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={filteredDispatches.length === 0}
              onClick={handleExportArchivePdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              Export Archive PDF
            </button>
            {onOpenComms && (
              <button
                type="button"
                onClick={() =>
                  onOpenComms({
                    roomLabel: query.trim() || 'News Briefing',
                    initialTab: 'translate',
                    initialText: latestResult
                      ? `${latestResult.query}\n\n${latestResult.summary}`
                      : '',
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-100 whitespace-nowrap"
              >
                <Languages className="h-3.5 w-3.5 text-[#6FD0DF]" />
                Voice Translator
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-slate-800 border-t border-slate-800 bg-slate-950/60">
          <div className="px-5 py-2.5 flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-slate-400">Saved Briefings</span>
            <span className="font-mono text-sm font-bold text-white tabular-nums">
              {dispatches.length}
            </span>
          </div>
          <div className="px-5 py-2.5 flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-slate-400">Cited Sources</span>
            <span className="font-mono text-sm font-bold text-[#6FD0DF] tabular-nums">
              {totalCitations}
            </span>
          </div>
          <div className="px-5 py-2.5 flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-slate-400">Regions Tracked</span>
            <span className="font-mono text-sm font-bold text-white tabular-nums">
              {availableRegions.length}
            </span>
          </div>
        </div>
      </header>

      {/* Editorial Topic Visual Desk — Click any desk beat to pre-fill query */}
      <section aria-label="Featured Intelligence Beats" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {LIVE_NEWS_TOPIC_DECK.map((beat) => (
          <div
            key={beat.category}
            role="button"
            tabIndex={0}
            onClick={() => {
              if (beat.queryHint) setQuery(beat.queryHint);
              if (beat.regionHint) setRegion(beat.regionHint);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (beat.queryHint) setQuery(beat.queryHint);
                if (beat.regionHint) setRegion(beat.regionHint);
              }
            }}
            className="group cursor-pointer text-left rounded-xl overflow-hidden border border-[#E2E6EA] hover:border-[#0F4C5C]/50 transition-colors focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          >
            <EditorialPhotoBanner
              photo={beat}
              eyebrow={beat.category}
              title={beat.regionHint || 'Global Desk'}
              subtitle={beat.caption}
              heightClass="h-28 sm:h-32"
              compact
              showCredit={false}
              aiContext={{
                kind: 'news',
                title: beat.category,
                region: beat.regionHint || 'Global',
                summary: beat.caption,
                subjectKey: `news-beat:${beat.category}`,
              }}
            />
          </div>
        ))}
      </section>

      {/* Search / Live Sweep Panel */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSweep();
        }}
        className="bg-white border border-[#E2E6EA] rounded-xl p-4 sm:p-5 space-y-4 shadow-xs"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative flex items-center">
            <label htmlFor="news-query" className="sr-only">
              News briefing topic
            </label>
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="news-query"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search breaking developments, chokepoints, sanctions, infrastructure..."
              className="w-full pl-9 pr-10 py-2.5 text-sm border border-[#E2E6EA] rounded-lg bg-[#FAFBFD] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
            <button
              type="button"
              onClick={toggleQueryDictation}
              title={dictatingQuery ? 'Stop voice search' : 'Speak search topic'}
              aria-label={dictatingQuery ? 'Stop voice search' : 'Speak search topic'}
              className={`absolute right-2 p-1.5 rounded-md ${
                dictatingQuery
                  ? 'bg-red-100 text-red-700'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {dictatingQuery ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
          </div>
          <div className="md:col-span-3 relative">
            <label htmlFor="news-region" className="sr-only">
              Geographic region
            </label>
            <Globe className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="news-region"
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Region (optional)"
              className="w-full pl-8 pr-3 py-2.5 text-sm border border-[#E2E6EA] rounded-lg bg-[#FAFBFD] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="news-focus" className="sr-only">
              Analytical lens
            </label>
            <select
              id="news-focus"
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              className="w-full px-3 py-2.5 text-sm bg-[#FAFBFD] border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            >
              {FOCUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <VoiceRecorderButton
              compact
              label="Voice Topic"
              onTranscript={(spoken) => setQuery(spoken)}
              onError={(msg) => setError(msg)}
            />
            <span className="text-slate-400 pl-1 pr-0.5">|</span>
            {PRESET_TOPICS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => void runSweep(preset.query, preset.region, preset.focus)}
                className="px-2.5 py-1 rounded-md border border-[#E2E6EA] bg-[#F8FAFC] hover:border-[#0F4C5C]/40 hover:bg-[#0F4C5C]/5 text-slate-700 hover:text-[#0F4C5C] text-[11px] font-medium transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Running Sweep...
              </>
            ) : (
              'Run Live Sweep'
            )}
          </button>
        </div>
      </form>

      {/* Translation & Audio Control Strip */}
      <div className="bg-white border border-[#E2E6EA] rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
            Translation
          </span>
          <select
            value={newsLangCode}
            onChange={(e) => setNewsLangCode(e.target.value)}
            aria-label="News translation language"
            className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1 bg-[#FAFBFD]"
          >
            {TRANSLATION_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={autoTranslateNews}
              onChange={(e) => setAutoTranslateNews(e.target.checked)}
            />
            Auto-translate sweeps
          </label>
          <button
            type="button"
            disabled={batchTranslating || dispatches.length === 0}
            onClick={() => void handleTranslateAllSaved()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 disabled:opacity-50 text-[#0F4C5C] font-medium whitespace-nowrap"
          >
            {batchTranslating && <Loader2 className="h-3 w-3 animate-spin" />}
            {batchTranslating ? 'Translating...' : 'Translate All Saved'}
          </button>
          <div className="inline-flex rounded-md border border-[#E2E6EA] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowTranslatedView(false)}
              className={`px-2.5 py-1 font-medium ${
                !showTranslatedView
                  ? 'bg-[#0B1220] text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => setShowTranslatedView(true)}
              className={`px-2.5 py-1 font-medium ${
                showTranslatedView
                  ? 'bg-[#0B1220] text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Translated
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500">Audio speed</span>
          <div className="inline-flex rounded border border-[#E2E6EA] overflow-hidden">
            {PLAYBACK_RATES.map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => {
                  setSpeechRate(rate);
                  playerRef.current?.setRate(rate);
                }}
                className={`px-1.5 py-1 font-mono text-[10px] ${
                  speechRate === rate
                    ? 'bg-[#0F4C5C] text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {rate}×
              </button>
            ))}
          </div>
          {speechState.status !== 'idle' && (
            <div className="inline-flex items-center gap-1.5 pl-2 border-l border-[#E2E6EA]">
              <button
                type="button"
                onClick={() =>
                  speechState.status === 'paused'
                    ? playerRef.current?.resume()
                    : playerRef.current?.pause()
                }
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-800 font-medium"
              >
                {speechState.status === 'paused' ? (
                  <>
                    <Play className="h-3 w-3" />
                    Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3" />
                    Pause
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => playerRef.current?.stop()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-red-700 font-medium"
              >
                <Square className="h-3 w-3" />
                Stop
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-800 rounded-lg px-4 py-3 text-sm"
        >
          {error}
        </div>
      )}

      {speechState.error && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-4 py-2.5 text-xs"
        >
          {speechState.error}
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <div className="bg-white border border-[#E2E6EA] rounded-xl p-6 space-y-3 animate-pulse">
          <div className="h-5 w-2/5 bg-slate-200 rounded" />
          <div className="h-3.5 w-full bg-slate-100 rounded" />
          <div className="h-3.5 w-11/12 bg-slate-100 rounded" />
          <div className="h-3.5 w-4/5 bg-slate-100 rounded" />
        </div>
      )}

      {/* Featured Latest Briefing Hero Card */}
      {latestResult && !isLoading && (
        <article className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
          <EditorialPhotoBanner
            photo={getNewsTopicImage(latestResult.query, latestResult.region)}
            eyebrow={`Latest Dispatch · ${latestResult.region || 'Global'} · ${latestResult.focus}`}
            title={showLatestTranslated ? latestTranslation.translatedTitle : latestResult.query}
            metaRight={formatIst(latestResult.generatedAt)}
            heightClass="h-44 sm:h-52"
            aiContext={{
              kind: 'news',
              title: latestResult.query,
              region: latestResult.region || 'Global',
              summary: latestResult.summary.slice(0, 320),
              subjectKey: `news-live:${latestResult.query}:${latestResult.region || 'global'}`,
            }}
            autoGenerateAi
          />
          <div className="px-5 py-3.5 bg-[#0B1220] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-[#6FD0DF]">
                <span>Latest Dispatch</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-300">{latestResult.region || 'Global'}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-300">{latestResult.focus}</span>
                <span className="text-slate-500">·</span>
                <span className="text-slate-400">{formatIst(latestResult.generatedAt)}</span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold leading-snug text-white">
                {showLatestTranslated ? latestTranslation.translatedTitle : latestResult.query}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  handleExportDispatchPdf({
                    title: showLatestTranslated
                      ? latestTranslation.translatedTitle
                      : latestResult.query,
                    region: latestResult.region,
                    focus: latestResult.focus,
                    generatedAt: latestResult.generatedAt,
                    summary: showLatestTranslated
                      ? latestTranslation.translatedSummary
                      : latestResult.summary,
                    sources: latestResult.sources,
                    translationNote: showLatestTranslated
                      ? `${latestTranslation.detectedLanguage} → ${latestTranslation.targetLabel}`
                      : undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-semibold whitespace-nowrap"
              >
                <FileDown className="h-3.5 w-3.5" />
                PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  const text = showLatestTranslated
                    ? `${latestTranslation.translatedTitle}. ${latestTranslation.translatedSummary}`
                    : `${latestResult.query}. ${latestResult.summary}`;
                  const loc = showLatestTranslated
                    ? latestTranslation.targetLocale
                    : resolveSpeechLocale('auto');
                  speakBriefing('__latest__', text, loc);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-100 text-xs font-medium whitespace-nowrap"
              >
                {speechState.activeId === '__latest__' && speechState.status !== 'idle' ? (
                  <RotateCcw className="h-3.5 w-3.5 text-[#6FD0DF]" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#6FD0DF]" />
                )}
                {speechState.activeId === '__latest__' && speechState.status !== 'idle'
                  ? 'Replay'
                  : 'Listen'}
              </button>
              <select
                aria-label="Select case for saving news dispatch"
                value={targetCaseId}
                onChange={(e) => setTargetCaseId(e.target.value)}
                className="text-xs bg-slate-900 text-slate-100 border border-slate-700 rounded-md px-2.5 py-1.5"
              >
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleSaveLatest}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save to Case
              </button>
            </div>
          </div>

          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              {latestResult.notice && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  {latestResult.notice}
                </p>
              )}
              <div className="text-sm text-slate-700 whitespace-pre-wrap leading-7">
                {showLatestTranslated ? latestTranslation.translatedSummary : latestResult.summary}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E6EA]">
                <button
                  type="button"
                  disabled={translatingKey === '__latest__'}
                  onClick={() => {
                    setShowTranslatedView(true);
                    void translateNewsItem(
                      '__latest__',
                      latestResult.query,
                      latestResult.summary,
                      newsLangCode
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] text-xs font-medium whitespace-nowrap disabled:opacity-60"
                >
                  {translatingKey === '__latest__' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Languages className="h-3.5 w-3.5" />
                  )}
                  {translatingKey === '__latest__'
                    ? 'Translating...'
                    : `Translate → ${selectedLang.label}`}
                </button>
                <InlineTranslateButton
                  label="Other Language"
                  defaultTargetCode={newsLangCode}
                  text={`${latestResult.query}\n\n${latestResult.summary}`}
                  onNotify={onNotify}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const out = showLatestTranslated
                      ? `${latestTranslation.translatedTitle}\n\n${latestTranslation.translatedSummary}`
                      : `${latestResult.query}\n\n${latestResult.summary}`;
                    try {
                      await navigator.clipboard.writeText(out);
                      onNotify('Copied news briefing.');
                    } catch {
                      onNotify('Clipboard unavailable.');
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            </div>

            <aside className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[#E2E6EA] pt-4 lg:pt-0 lg:pl-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                  Source Citations
                </h3>
                <span className="font-mono text-[11px] text-slate-500">
                  {latestResult.sources.length}
                </span>
              </div>
              {latestResult.sources.length === 0 ? (
                <p className="text-xs text-slate-500 leading-relaxed">
                  No direct web links were returned for this query.
                </p>
              ) : (
                <ul className="space-y-2">
                  {latestResult.sources.map((src) => (
                    <li key={src.url}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block p-2.5 rounded-lg border border-[#E2E6EA] bg-[#FAFBFD] hover:border-[#0F4C5C]/40 hover:bg-[#0F4C5C]/5 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-medium text-slate-800 group-hover:text-[#0F4C5C] leading-snug">
                            {src.title}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400 group-hover:text-[#0F4C5C]" />
                        </div>
                        <p className="mt-1 font-mono text-[10px] text-slate-500 truncate">
                          {extractHostname(src.url)}
                        </p>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>
        </article>
      )}

      {/* Saved Dispatches Archive Section */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Saved Dispatches Archive
            </h2>
            <p className="text-xs text-slate-500">
              Showing {filteredDispatches.length} of {dispatches.length} archived briefing(s).
            </p>
          </div>

          {dispatches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={archiveSearch}
                  onChange={(e) => setArchiveSearch(e.target.value)}
                  placeholder="Filter archive..."
                  aria-label="Filter saved news dispatches"
                  className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E6EA] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>
              <select
                value={archiveFocus}
                onChange={(e) => setArchiveFocus(e.target.value)}
                aria-label="Filter dispatches by focus"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
              >
                <option value="all">All Lenses</option>
                {FOCUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={archiveRegion}
                onChange={(e) => setArchiveRegion(e.target.value)}
                aria-label="Filter dispatches by region"
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
              >
                <option value="all">All Regions</option>
                {availableRegions.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {dispatches.length === 0 ? (
          <div className="bg-white border border-[#E2E6EA] rounded-xl p-10 text-center space-y-2">
            <Newspaper className="h-7 w-7 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-700">No saved briefings yet.</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Run a live sweep above and click &ldquo;Save to Case&rdquo; to build an auditable,
              exportable newsroom archive.
            </p>
          </div>
        ) : filteredDispatches.length === 0 ? (
          <div className="bg-white border border-[#E2E6EA] rounded-xl p-8 text-center text-xs text-slate-500">
            No archived dispatches match your current filters.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
            {filteredDispatches.map((d) => {
              const linkedCase = cases.find((c) => c.id === d.caseId);
              const tr = translations[d.id];
              const showTr = showTranslatedView && tr && tr.targetCode === newsLangCode;
              const isTranslating = translatingKey === d.id;
              const isExpanded = Boolean(expandedIds[d.id]);
              const displayTitle = showTr ? tr.translatedTitle : d.query;
              const displaySummary = showTr ? tr.translatedSummary : d.summary;

              return (
                <article
                  key={d.id}
                  className="group bg-white border border-[#E2E6EA] rounded-xl flex flex-col overflow-hidden hover:border-slate-300 transition-colors"
                >
                  <EditorialPhotoBanner
                    photo={getNewsTopicImage(`${d.query} ${d.focus}`, d.region)}
                    eyebrow={`${d.focus} · ${d.region || 'Global'}`}
                    metaRight={formatIst(d.generatedAt)}
                    heightClass="h-24"
                    compact
                    showCredit={false}
                    aiContext={{
                      kind: 'news',
                      title: d.query,
                      region: d.region || 'Global',
                      summary: d.summary.slice(0, 260),
                      subjectKey: `news-archive:${d.id}`,
                    }}
                  />
                  <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E6EA] flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-semibold uppercase text-[#0F4C5C] truncate">
                        {d.focus}
                      </span>
                      <span>·</span>
                      <span className="truncate">{d.region || 'Global'}</span>
                      {linkedCase && (
                        <>
                          <span>·</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-800 font-semibold">
                            {linkedCase.code}
                          </span>
                        </>
                      )}
                    </div>
                    <span className="shrink-0 tabular-nums">{formatIst(d.generatedAt)}</span>
                  </div>

                  <div className="p-4 flex-1 flex flex-col space-y-3">
                    <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 leading-snug">
                      {displayTitle}
                    </h3>

                    <p
                      className={`text-xs text-slate-700 whitespace-pre-wrap leading-relaxed ${
                        isExpanded ? '' : 'line-clamp-5'
                      }`}
                    >
                      {displaySummary}
                    </p>

                    {displaySummary.length > 280 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(d.id)}
                        className="self-start inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C5C] hover:underline"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3 w-3" />
                            Show less
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3 w-3" />
                            Read full briefing
                          </>
                        )}
                      </button>
                    )}

                    {d.sources.length > 0 && (
                      <div className="pt-2 border-t border-[#E2E6EA] flex flex-wrap gap-1.5">
                        {d.sources.slice(0, isExpanded ? d.sources.length : 3).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-[#FAFBFD] hover:border-[#0F4C5C]/40 text-[11px] text-[#0F4C5C] hover:underline max-w-[230px]"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                            <span className="truncate">{extractHostname(src.url)}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="px-4 py-2.5 border-t border-[#E2E6EA] bg-[#FAFBFD] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleExportDispatchPdf({
                            title: displayTitle,
                            region: d.region,
                            focus: d.focus,
                            generatedAt: d.generatedAt,
                            summary: displaySummary,
                            sources: d.sources,
                            caseCode: linkedCase?.code,
                            translationNote: showTr ? tr.targetLabel : undefined,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-[11px] font-semibold text-[#0F4C5C]"
                      >
                        <FileDown className="h-3 w-3" />
                        PDF
                      </button>
                      <button
                        type="button"
                        disabled={isTranslating}
                        onClick={() => {
                          setShowTranslatedView(true);
                          void translateNewsItem(d.id, d.query, d.summary, newsLangCode);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700 disabled:opacity-60"
                      >
                        {isTranslating ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Languages className="h-3 w-3 text-[#0F4C5C]" />
                        )}
                        {showTr ? 'Re-translate' : selectedLang.label}
                      </button>
                      <InlineTranslateButton
                        compact
                        label="More"
                        defaultTargetCode={newsLangCode}
                        text={`${d.query}\n\n${d.summary}`}
                        onNotify={onNotify}
                      />
                      {onSendDispatchToInvestigation && (
                        <button
                          type="button"
                          onClick={() => onSendDispatchToInvestigation(d)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-[11px] font-semibold text-[#0F4C5C]"
                        >
                          To Investigation
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          speakBriefing(
                            d.id,
                            `${displayTitle}. ${displaySummary}`,
                            showTr ? tr.targetLocale : resolveSpeechLocale('auto')
                          )
                        }
                        aria-label={`Listen to dispatch ${d.query}`}
                        title="Listen"
                        className="p-1.5 text-slate-500 hover:text-[#0F4C5C] rounded hover:bg-slate-100"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              `${displayTitle}\n\n${displaySummary}`
                            );
                            onNotify('Copied dispatch.');
                          } catch {
                            onNotify('Clipboard unavailable.');
                          }
                        }}
                        aria-label={`Copy dispatch ${d.query}`}
                        title="Copy"
                        className="p-1.5 text-slate-500 hover:text-[#0F4C5C] rounded hover:bg-slate-100"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDispatch(d.id)}
                        aria-label={`Delete dispatch ${d.query}`}
                        title="Delete"
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
