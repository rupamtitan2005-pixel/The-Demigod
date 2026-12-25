import { useState } from 'react';
import {
  ExternalLink,
  History,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  EVIDENCE_CLASSES,
  type AuditEntry,
  type CountryProfile,
  type EvidenceClass,
  type IntelCase,
  type ResearchItem,
  type ResearchItemType,
} from '../types/intel';
import { OPEN_DATA_RESOURCES, getAgentById } from '../data/seedData';
import { countByEvidenceClass } from '../utils/research';

interface ResearchLibraryViewProps {
  items: ResearchItem[];
  countries: CountryProfile[];
  cases: IntelCase[];
  auditLog: AuditEntry[];
  onAddItem: (item: Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteItem: (id: string) => void;
  onNotify: (msg: string) => void;
}

type LibraryTab = 'archive' | 'assistant' | 'audit' | 'opendata';

const ITEM_TYPES: ResearchItemType[] = [
  'Note',
  'Document',
  'PDF Ref',
  'Image Ref',
  'Web Link',
  'Question',
];

export function ResearchLibraryView({
  items,
  countries,
  cases,
  auditLog,
  onAddItem,
  onDeleteItem,
  onNotify,
}: ResearchLibraryViewProps) {
  const [tab, setTab] = useState<LibraryTab>('archive');
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [countryId, setCountryId] = useState(countries[0]?.id ?? '');
  const [projectTag, setProjectTag] = useState('');
  const [itemType, setItemType] = useState<ResearchItemType>('Note');
  const [evidenceClass, setEvidenceClass] = useState<EvidenceClass>('Single-source reporting');
  const [facts, setFacts] = useState('');
  const [assumptions, setAssumptions] = useState('');
  const [competing, setCompeting] = useState('');
  const [question, setQuestion] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [author, setAuthor] = useState('');
  const [year, setYear] = useState('2026');
  const [tags, setTags] = useState('');

  // AI Research Assistant state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);

  const evidenceCounts = countByEvidenceClass(items);

  const filtered = items.filter((item) => {
    if (countryFilter !== 'all' && item.countryId !== countryFilter) return false;
    if (classFilter !== 'all' && item.evidenceClass !== classFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.projectTag.toLowerCase().includes(q) ||
      item.facts.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddItem({
      title: title.trim(),
      countryId: countryId || undefined,
      projectTag: projectTag.trim() || 'General Research',
      itemType,
      evidenceClass,
      facts: facts.trim() || 'Pending verified factual notes.',
      assumptions: assumptions.trim(),
      competingExplanations: competing
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      unansweredQuestion: question.trim(),
      sourceUrl: sourceUrl.trim(),
      citationAuthor: author.trim() || 'Meridian Desk Analyst',
      citationYear: year.trim() || '2026',
      tags: tags
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    });
    setTitle('');
    setProjectTag('');
    setFacts('');
    setAssumptions('');
    setCompeting('');
    setQuestion('');
    setSourceUrl('');
    setAuthor('');
    setTags('');
    setShowAdd(false);
    onNotify(`Saved "${title.trim()}" to Research Library.`);
  };

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiQuestion.trim();
    if (q.length < 5) {
      setAiError('Enter a question of at least 5 characters.');
      return;
    }
    setAiLoading(true);
    setAiError(null);

    // Build compact context strictly from user's collected workspace records
    const countryCtx = countries
      .map(
        (c) =>
          `Country: ${c.name} (${c.region}, confidence: ${c.confidenceRating}). Overview: ${c.overview} Assessment: ${c.analystAssessment}`
      )
      .join('\n');
    const itemsCtx = items
      .map(
        (r) =>
          `Record: ${r.title} [${r.evidenceClass}] (${r.projectTag}). Facts: ${r.facts} Assumptions: ${r.assumptions} Unanswered: ${r.unansweredQuestion}`
      )
      .join('\n');
    const documentsContext = `${countryCtx}\n\n${itemsCtx}`.slice(0, 22000);

    try {
      const resp = await fetch('/api/intel/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, documentsContext }),
      });
      const data = (await resp.json()) as { answer?: string; error?: string };
      if (!resp.ok) {
        setAiError(data.error || 'Research assistant request failed.');
      } else {
        setAiAnswer(data.answer || 'No response returned.');
      }
    } catch {
      setAiError('Network error reaching the research assistant endpoint.');
    } finally {
      setAiLoading(false);
    }
  };

  const countryName = (id?: string) =>
    countries.find((c) => c.id === id)?.name ?? 'Global';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EA]">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Research Library &amp; Notebook
          </h1>
          <p className="text-sm text-slate-600">
            Separate verified facts from assumptions, track competing explanations, classify
            evidence, query collected records, and maintain a full change audit trail.
          </p>
        </div>
        {tab === 'archive' && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="h-3.5 w-3.5" />
            New Record
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Research library sections"
        className="inline-flex flex-wrap items-center gap-1 bg-[#EAECEF] p-1 rounded-lg"
      >
        {(
          [
            { id: 'archive', label: `Archive & Notes (${items.length})` },
            { id: 'assistant', label: 'AI Research Assistant' },
            { id: 'audit', label: `Audit Trail (${auditLog.length})` },
            { id: 'opendata', label: 'Open Data Sources' },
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

      {tab === 'archive' && (
        <div className="space-y-5">
          {/* Evidence Classification Summary Bar */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 border border-[#E2E6EA] bg-white rounded-lg overflow-hidden">
            {EVIDENCE_CLASSES.map((cls, i) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(classFilter === cls ? 'all' : cls)}
                className={`p-3.5 text-left transition-colors ${
                  i < EVIDENCE_CLASSES.length - 1 ? 'border-b lg:border-b-0 border-r border-[#E2E6EA]' : ''
                } ${classFilter === cls ? 'bg-[#0F4C5C]/10' : 'hover:bg-slate-50'}`}
              >
                <p className="text-[11px] text-slate-500 leading-snug">{cls}</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {evidenceCounts[cls]}
                </p>
              </button>
            ))}
          </div>

          {showAdd && (
            <form
              onSubmit={handleCreate}
              className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Add Structured Research Record
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  aria-label="Close record form"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Record title"
                  aria-label="Record title"
                  className="md:col-span-2 text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <select
                  value={itemType}
                  onChange={(e) => setItemType(e.target.value as ResearchItemType)}
                  aria-label="Item type"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                >
                  {ITEM_TYPES.map((it) => (
                    <option key={it} value={it}>
                      {it}
                    </option>
                  ))}
                </select>
                <select
                  value={evidenceClass}
                  onChange={(e) => setEvidenceClass(e.target.value as EvidenceClass)}
                  aria-label="Evidence classification"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                >
                  {EVIDENCE_CLASSES.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
                <select
                  value={countryId}
                  onChange={(e) => setCountryId(e.target.value)}
                  aria-label="Linked country"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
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
                  value={projectTag}
                  onChange={(e) => setProjectTag(e.target.value)}
                  placeholder="Project (e.g. Bhutan country assessment)"
                  aria-label="Project tag"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="Citation author / agency"
                  aria-label="Citation author"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
                <input
                  type="text"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="Year"
                  aria-label="Citation year"
                  className="text-xs font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <textarea
                  rows={2}
                  value={facts}
                  onChange={(e) => setFacts(e.target.value)}
                  placeholder="Verified or reported facts..."
                  aria-label="Facts"
                  className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <textarea
                  rows={2}
                  value={assumptions}
                  onChange={(e) => setAssumptions(e.target.value)}
                  placeholder="Explicit analyst assumptions..."
                  aria-label="Assumptions"
                  className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <textarea
                  rows={2}
                  value={competing}
                  onChange={(e) => setCompeting(e.target.value)}
                  placeholder="Competing explanations (one per line)..."
                  aria-label="Competing explanations"
                  className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
                />
                <div className="space-y-2">
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Unanswered question to verify next..."
                    aria-label="Unanswered question"
                    className="w-full text-xs border border-[#E2E6EA] rounded-md px-3 py-2"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="url"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="Source URL (optional)"
                      aria-label="Source URL"
                      className="text-xs border border-[#E2E6EA] rounded-md px-3 py-2"
                    />
                    <input
                      type="text"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      placeholder="Tags (comma-separated)"
                      aria-label="Tags"
                      className="text-xs border border-[#E2E6EA] rounded-md px-3 py-2"
                    />
                  </div>
                </div>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
              >
                Save Research Record
              </button>
            </form>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search notes, facts, projects, or tags..."
                aria-label="Search research archive"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
            </div>
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              aria-label="Filter by country"
              className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2.5"
            >
              <option value="all">All countries</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {classFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setClassFilter('all')}
                className="text-xs text-[#0F4C5C] hover:underline font-medium"
              >
                Clear classification filter
              </button>
            )}
          </div>

          <div className="space-y-4">
            {filtered.map((item) => (
              <article
                key={item.id}
                className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {countryName(item.countryId)} · {item.itemType} · {item.projectTag} ·{' '}
                      <span className="font-medium text-[#0F4C5C]">{item.evidenceClass}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label={`Delete record ${item.title}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
                  <div className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-md p-3">
                    <p className="font-semibold text-slate-800 mb-1">Facts / Evidence</p>
                    <p className="text-slate-600">{item.facts}</p>
                  </div>
                  <div className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-md p-3">
                    <p className="font-semibold text-slate-800 mb-1">Assumptions</p>
                    <p className="text-slate-600">{item.assumptions || 'None documented.'}</p>
                  </div>
                </div>

                {item.competingExplanations.length > 0 && (
                  <div className="text-xs space-y-1">
                    <p className="font-semibold text-slate-800">Competing Explanations</p>
                    <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                      {item.competingExplanations.map((exp, idx) => (
                        <li key={idx}>{exp}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {item.unansweredQuestion && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    <span className="font-semibold">Open question:</span> {item.unansweredQuestion}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E6EA] text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      Cite: {item.citationAuthor} ({item.citationYear})
                    </span>
                    {item.tags.length > 0 && <span>Tags: {item.tags.join(', ')}</span>}
                  </div>
                  {item.sourceUrl && (
                    <a
                      href={item.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#0F4C5C] hover:underline font-medium"
                    >
                      Source link
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </article>
            ))}

            {filtered.length === 0 && (
              <div className="bg-white border border-[#E2E6EA] rounded-lg p-10 text-center text-sm text-slate-500">
                No research records match your filter.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'assistant' && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-5 max-w-4xl">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#0F4C5C]" />
              Workspace Research Assistant
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Query your collected country dossiers ({countries.length}), research records (
              {items.length}), and active cases ({cases.length}). Identifies contradictions,
              separates verified facts from assumptions, and suggests follow-up research.
            </p>
          </div>

          <form onSubmit={handleAskAssistant} className="space-y-3">
            <textarea
              rows={3}
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              placeholder="e.g. Compare energy vulnerabilities across Bhutan, Seychelles, and Singapore and highlight single-source claims."
              aria-label="Research assistant question"
              className="w-full text-sm border border-[#E2E6EA] rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={aiLoading}
                className="px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium"
              >
                {aiLoading ? 'Analyzing Workspace...' : 'Analyze Collected Records'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setAiQuestion(
                    'Summarize all unverified or single-source claims across my dossiers and list the top next verification steps.'
                  )
                }
                className="px-3 py-2 rounded-lg border border-[#E2E6EA] text-xs text-slate-700 hover:bg-slate-50"
              >
                Load gap-check prompt
              </button>
            </div>
          </form>

          {aiError && (
            <div
              role="alert"
              className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
            >
              {aiError}
            </div>
          )}

          {aiAnswer && (
            <div className="p-5 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
              {aiAnswer}
            </div>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center gap-2">
            <History className="h-4 w-4 text-[#0F4C5C]" />
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Workspace Change Audit Trail
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Timestamp</th>
                  <th className="py-2.5 px-4">Analyst</th>
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Target</th>
                  <th className="py-2.5 px-5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EA] text-xs">
                {auditLog.map((entry) => {
                  const actor = getAgentById(entry.actorId);
                  return (
                    <tr key={entry.id}>
                      <td className="py-3 px-5 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {actor.name}
                      </td>
                      <td className="py-3 px-4 text-[#0F4C5C] font-medium whitespace-nowrap">
                        {entry.action}
                      </td>
                      <td className="py-3 px-4 text-slate-800">{entry.target}</td>
                      <td className="py-3 px-5 text-slate-600">{entry.detail}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'opendata' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {OPEN_DATA_RESOURCES.map((res) => (
            <a
              key={res.name}
              href={res.url}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white border border-[#E2E6EA] hover:border-slate-300 rounded-lg p-5 flex flex-col justify-between gap-3 transition-colors"
            >
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[#0F4C5C]">{res.category}</p>
                <h3 className="font-display text-sm font-semibold text-slate-900">{res.name}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{res.description}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                Open source
                <ExternalLink className="h-3 w-3" />
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
