import { useState } from 'react';
import {
  BookmarkPlus,
  ExternalLink,
  Loader2,
  Newspaper,
  Search,
  Trash2,
} from 'lucide-react';
import type { IntelCase, NewsDispatch, NewsSourceLink } from '../types/intel';
import { InlineTranslateButton } from './InlineTranslateButton';

interface LiveNewsViewProps {
  cases: IntelCase[];
  activeCaseId: string;
  dispatches: NewsDispatch[];
  onSaveDispatch: (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => void;
  onDeleteDispatch: (id: string) => void;
  onNotify: (msg: string) => void;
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="pb-5 border-b border-[#E2E6EA]">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
          Live OSINT News &amp; Briefing Desk
        </h1>
        <p className="mt-1 text-sm text-slate-600 max-w-2xl">
          Run live web-grounded research sweeps with clickable source citations and save verified
          briefings directly into active investigation cases.
        </p>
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
          <div className="md:col-span-6 relative">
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
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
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
                {latestResult.query}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                {latestResult.region || 'Global'} · {latestResult.focus} ·{' '}
                {latestResult.generatedAt.slice(0, 16).replace('T', ' ')} UTC
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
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
                {latestResult.summary}
              </div>
              <InlineTranslateButton
                label="Translate Dispatch"
                text={`${latestResult.query}\n\n${latestResult.summary}`}
                onNotify={onNotify}
              />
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
              return (
                <div
                  key={d.id}
                  className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{d.query}</h3>
                      <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                        {linkedCase ? `${linkedCase.code} · ` : ''}
                        {d.region || 'Global'} · {d.generatedAt.slice(0, 16).replace('T', ' ')} UTC
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteDispatch(d.id)}
                      aria-label={`Delete dispatch ${d.query}`}
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed line-clamp-4">
                    {d.summary}
                  </p>
                  <InlineTranslateButton
                    compact
                    label="Translate"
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
