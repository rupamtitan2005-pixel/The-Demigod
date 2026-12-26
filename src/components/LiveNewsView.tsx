import { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Copy,
  ExternalLink,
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

interface LiveNewsViewProps {
  cases: IntelCase[];
  activeCaseId: string;
  dispatches: NewsDispatch[];
  onSaveDispatch: (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => void;
  onDeleteDispatch: (id: string) => void;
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

const PRESET_TOPICS = [
  { label: 'Rotterdam Port Freight', query: 'Port of Rotterdam container congestion and rail freight delays', region: 'Netherlands' },
  { label: 'Global Maritime Trade', query: 'global container shipping chokepoints and rerouting updates', region: 'Global' },
  { label: 'Subsea Cable Security', query: 'submarine internet cable maintenance and coastal resilience', region: 'Europe / Mediterranean' },
  { label: 'Critical Infrastructure', query: 'energy grid resilience and industrial supply chain disruptions', region: 'Global' },
];

export function LiveNewsView({
  cases,
  activeCaseId,
  dispatches,
  onSaveDispatch,
  onDeleteDispatch,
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
      const translatedSummary = parts.length > 1 ? parts.slice(1).join('\n').trim() : res.translatedText.trim();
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

  const runSweep = async (overrideQuery?: string, overrideRegion?: string) => {
    const q = (overrideQuery ?? query).trim();
    const r = (overrideRegion ?? region).trim();
    if (q.length < 3) {
      setError('Enter a topic or search query of at least 3 characters.');
      return;
    }

    if (overrideQuery) setQuery(q);
    if (overrideRegion !== undefined) setRegion(r);

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/intel/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, region: r, focus }),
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

  const latestTranslation = translations.__latest__;
  const showLatestTranslated =
    showTranslatedView && latestTranslation && latestTranslation.targetCode === newsLangCode;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EA]">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Live OSINT News &amp; Briefing Desk
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Run live web-grounded research sweeps with clickable citations, instant multi-language
            translation, and voice briefing playback.
          </p>
        </div>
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
            Open Voice Translator
          </button>
        )}
      </div>

      {/* Global News Desk Translation & Audio Bar */}
      <div className="bg-white border border-[#E2E6EA] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
            <Languages className="h-4 w-4 text-[#0F4C5C]" />
            News Translation
          </span>
          <select
            value={newsLangCode}
            onChange={(e) => setNewsLangCode(e.target.value)}
            aria-label="News translation language"
            className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5 bg-white"
          >
            {TRANSLATION_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-slate-600">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-50 text-white font-medium whitespace-nowrap"
          >
            {batchTranslating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Languages className="h-3.5 w-3.5" />
            )}
            {batchTranslating ? 'Translating...' : 'Translate All Saved'}
          </button>
          <div className="inline-flex rounded-md border border-[#E2E6EA] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowTranslatedView(false)}
              className={`px-2.5 py-1 font-medium ${
                !showTranslatedView ? 'bg-[#0B1220] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => setShowTranslatedView(true)}
              className={`px-2.5 py-1 font-medium ${
                showTranslatedView ? 'bg-[#0B1220] text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Translated
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

      {/* Query Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSweep();
        }}
        className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4"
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
              placeholder="e.g., Suez Canal transit volumes, European port strikes..."
              className="w-full pl-9 pr-10 py-2.5 text-sm border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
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
          <div className="md:col-span-3">
            <label htmlFor="news-region" className="sr-only">
              Geographic region
            </label>
            <input
              id="news-region"
              type="text"
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="Region (optional)"
              className="w-full px-3 py-2.5 text-sm border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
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
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            >
              <option value="general">General briefing</option>
              <option value="maritime & logistics">Maritime &amp; logistics</option>
              <option value="infrastructure & energy">Infrastructure &amp; energy</option>
              <option value="regulatory & corporate">Regulatory &amp; corporate</option>
              <option value="cyber & telecom">Cyber &amp; telecom</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <VoiceRecorderButton
              compact
              label="Voice Topic"
              onTranscript={(spoken) => setQuery(spoken)}
              onError={(msg) => setError(msg)}
            />
            <span className="text-slate-500">Quick sweeps:</span>
            {PRESET_TOPICS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => void runSweep(preset.query, preset.region)}
                className="text-[#0F4C5C] hover:underline font-medium px-1.5 py-0.5 whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-sm font-medium whitespace-nowrap shrink-0"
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

      {/* Latest Result */}
      {isLoading && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-3 animate-pulse">
          <div className="h-4 w-1/3 bg-slate-200 rounded" />
          <div className="h-3 w-full bg-slate-100 rounded" />
          <div className="h-3 w-5/6 bg-slate-100 rounded" />
          <div className="h-3 w-4/6 bg-slate-100 rounded" />
        </div>
      )}

      {latestResult && !isLoading && (
        <article className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#F8F9FA]">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900">
                {showLatestTranslated ? latestTranslation.translatedTitle : latestResult.query}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {latestResult.region || 'Global'} · {latestResult.focus} ·{' '}
                {latestResult.generatedAt.slice(0, 16).replace('T', ' ')} UTC
                {showLatestTranslated
                  ? ` · ${latestTranslation.detectedLanguage} → ${latestTranslation.targetLabel}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={translatingKey === '__latest__'}
                onClick={() => {
                  setShowTranslatedView(true);
                  void translateNewsItem('__latest__', latestResult.query, latestResult.summary, newsLangCode);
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
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
              >
                {speechState.activeId === '__latest__' && speechState.status !== 'idle' ? (
                  <RotateCcw className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#0F4C5C]" />
                )}
                {speechState.activeId === '__latest__' && speechState.status !== 'idle'
                  ? 'Replay'
                  : 'Listen'}
              </button>
              <select
                aria-label="Select case for saving news dispatch"
                value={targetCaseId}
                onChange={(e) => setTargetCaseId(e.target.value)}
                className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save to Case
              </button>
            </div>
          </div>

          <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-3">
              {latestResult.notice && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  {latestResult.notice}
                </p>
              )}
              <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                {showLatestTranslated ? latestTranslation.translatedSummary : latestResult.summary}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <InlineTranslateButton
                  label="Translate to Another Language"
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Briefing
                </button>
              </div>
            </div>
            <div className="border-t lg:border-t-0 lg:border-l border-[#E2E6EA] pt-4 lg:pt-0 lg:pl-5 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Source Citations ({latestResult.sources.length})
              </h3>
              {latestResult.sources.length === 0 ? (
                <p className="text-xs text-slate-500">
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
                        className="group flex items-start gap-1.5 text-xs text-[#0F4C5C] hover:underline leading-snug"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400 group-hover:text-[#0F4C5C]" />
                        <span className="break-words">{src.title}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </article>
      )}

      {/* Saved Dispatches Archive */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Saved Dispatches ({dispatches.length})
        </h2>
        {dispatches.length === 0 ? (
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-8 text-center space-y-2">
            <Newspaper className="h-6 w-6 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-600">No saved briefings yet.</p>
            <p className="text-xs text-slate-500">
              Run a live sweep above and click &ldquo;Save to Case&rdquo; to build an auditable
              open-source timeline.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {dispatches.map((d) => {
              const linkedCase = cases.find((c) => c.id === d.caseId);
              const tr = translations[d.id];
              const showTr = showTranslatedView && tr && tr.targetCode === newsLangCode;
              const isTranslating = translatingKey === d.id;
              return (
                <div
                  key={d.id}
                  className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {showTr ? tr.translatedTitle : d.query}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                        {linkedCase ? `${linkedCase.code} · ` : ''}
                        {d.region || 'Global'} · {d.generatedAt.slice(0, 16).replace('T', ' ')} UTC
                        {showTr ? ` · ${tr.targetLabel}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isTranslating}
                        onClick={() => {
                          setShowTranslatedView(true);
                          void translateNewsItem(d.id, d.query, d.summary, newsLangCode);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] hover:bg-slate-50 text-[11px] font-medium text-[#0F4C5C] disabled:opacity-60"
                      >
                        {isTranslating ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Languages className="h-3 w-3" />
                        )}
                        {showTr ? 'Re-translate' : selectedLang.label}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          speakBriefing(
                            d.id,
                            showTr ? `${tr.translatedTitle}. ${tr.translatedSummary}` : `${d.query}. ${d.summary}`,
                            showTr ? tr.targetLocale : resolveSpeechLocale('auto')
                          )
                        }
                        aria-label={`Listen to dispatch ${d.query}`}
                        className="p-1.5 text-slate-500 hover:text-[#0F4C5C] rounded"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDispatch(d.id)}
                        aria-label={`Delete dispatch ${d.query}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed line-clamp-5">
                    {showTr ? tr.translatedSummary : d.summary}
                  </p>
                  <InlineTranslateButton
                    compact
                    label="Translate"
                    defaultTargetCode={newsLangCode}
                    text={`${d.query}\n\n${d.summary}`}
                    onNotify={onNotify}
                  />
                  {d.sources.length > 0 && (
                    <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1">
                      {d.sources.slice(0, 4).map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#0F4C5C] hover:underline inline-flex items-center gap-1"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span className="truncate max-w-[200px]">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
