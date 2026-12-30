import { useState, type ChangeEvent } from 'react';
import {
  ExternalLink,
  FileUp,
  History,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Table2,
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
import {
  analyzeAssumptionsAi,
  buildCountryContext,
  type AssumptionsAnalysisResponse,
} from '../utils/ai';
import {
  assessSourceFreshness,
  computeEvidenceReliabilityScore,
  detectContradictions,
  formatProvenanceCitation,
} from '../utils/analytics';
import { computeMissingProvenance } from '../utils/analysisEngine';
import {
  parseCsvTable,
  semanticPassageSearch,
  type SemanticSearchHit,
} from '../utils/intelEngines';
import { InlineTranslateButton } from './InlineTranslateButton';
import { AiAutofillBar } from './AiAutofillBar';
import { AiDraftNotice } from './AiDraftNotice';
import { SectionMasthead, SegmentedDistributionGraphic } from './ExecutiveGraphics';

interface ResearchLibraryViewProps {
  items: ResearchItem[];
  countries: CountryProfile[];
  cases: IntelCase[];
  auditLog: AuditEntry[];
  onAddItem: (item: Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteItem: (id: string) => void;
  onSendToInvestigation?: (item: ResearchItem) => void;
  onNotify: (msg: string) => void;
}

type LibraryTab = 'archive' | 'ingest' | 'assistant' | 'audit' | 'opendata';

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
  onSendToInvestigation,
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

  // AI Assumption Stress-Test state (new form + existing cards)
  const [formAiLoading, setFormAiLoading] = useState(false);
  const [formAiError, setFormAiError] = useState<string | null>(null);
  const [formAiSummary, setFormAiSummary] = useState<string | null>(null);
  const [cardAiLoadingId, setCardAiLoadingId] = useState<string | null>(null);
  const [cardAiErrorById, setCardAiErrorById] = useState<Record<string, string>>({});
  const [cardAiById, setCardAiById] = useState<Record<string, AssumptionsAnalysisResponse>>({});

  // Document Ingestion & OCR state
  const [ingestFileName, setIngestFileName] = useState('');
  const [ingestMimeType, setIngestMimeType] = useState('');
  const [ingestText, setIngestText] = useState('');
  const [ingestBase64, setIngestBase64] = useState('');
  const [ingestLoading, setIngestLoading] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [ingestCountryId, setIngestCountryId] = useState(countries[0]?.id ?? '');
  const [ingestResult, setIngestResult] = useState<{
    title: string;
    extractedText: string;
    summaryFacts: string;
    assumptions: string;
    entities: Array<{ name: string; type: string }>;
    dates: string[];
    locations: string[];
    tables: Array<{ title: string; headers: string[]; rows: string[][] }>;
    tags: string[];
    suggestedEvidenceClass: EvidenceClass;
  } | null>(null);

  // Semantic Passage Search state
  const [semQuery, setSemQuery] = useState('');
  const [semLoading, setSemLoading] = useState(false);
  const [semError, setSemError] = useState<string | null>(null);
  const [semLocalHits, setSemLocalHits] = useState<SemanticSearchHit[]>([]);
  const [semAiHits, setSemAiHits] = useState<
    Array<{ itemId: string; title: string; relevanceScore: number; passage: string; reason: string }>
  >([]);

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

  const handleAnalyzeFormAssumptions = async () => {
    if (facts.trim().length < 15 && assumptions.trim().length < 15 && title.trim().length < 5) {
      setFormAiError('Enter a title, facts, or assumptions (at least 15 characters) first.');
      return;
    }
    const country = countries.find((c) => c.id === countryId);
    setFormAiLoading(true);
    setFormAiError(null);
    setFormAiSummary(null);
    try {
      const res = await analyzeAssumptionsAi({
        title: title.trim(),
        facts: facts.trim(),
        existingAssumptions: assumptions.trim(),
        countryContext: buildCountryContext(country),
      });
      if (res.hiddenAssumptions.length > 0) {
        const lines = res.hiddenAssumptions.join(' ');
        setAssumptions((prev) => (prev.trim() ? `${prev.trim()} ${lines}` : lines));
      }
      if (res.competingExplanations.length > 0) {
        setCompeting((prev) => {
          const existing = prev.trim();
          const nextLines = res.competingExplanations.join('\n');
          return existing ? `${existing}\n${nextLines}` : nextLines;
        });
      }
      if (res.unansweredQuestions.length > 0 && !question.trim()) {
        setQuestion(res.unansweredQuestions[0]);
      }
      setEvidenceClass(res.suggestedEvidenceClass);
      setFormAiSummary(res.critiqueSummary);
      onNotify(`Populated assumptions & competing hypotheses (${res.suggestedEvidenceClass}).`);
    } catch (err) {
      setFormAiError(err instanceof Error ? err.message : 'Unable to analyze assumptions.');
    } finally {
      setFormAiLoading(false);
    }
  };

  const handleStressTestCard = async (item: ResearchItem) => {
    const country = countries.find((c) => c.id === item.countryId);
    setCardAiLoadingId(item.id);
    setCardAiErrorById((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    try {
      const res = await analyzeAssumptionsAi({
        title: item.title,
        facts: item.facts,
        existingAssumptions: item.assumptions,
        countryContext: buildCountryContext(country),
      });
      setCardAiById((prev) => ({ ...prev, [item.id]: res }));
      onNotify(`Completed assumption stress-test for "${item.title}".`);
    } catch (err) {
      setCardAiErrorById((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? err.message : 'Assumption check failed.',
      }));
    } finally {
      setCardAiLoadingId(null);
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIngestError(null);
    setIngestResult(null);
    setIngestFileName(file.name);
    setIngestMimeType(file.type || 'application/octet-stream');

    const lowerName = file.name.toLowerCase();
    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|tsv|json|xml|log)$/i.test(lowerName);

    const reader = new FileReader();
    if (isTextLike) {
      reader.onload = () => {
        const text = String(reader.result || '');
        setIngestText(text.slice(0, 30000));
        setIngestBase64('');
        if (/\.(csv|tsv)$/i.test(lowerName)) {
          const parsed = parseCsvTable(text, 25);
          if (parsed) {
            setIngestResult({
              title: file.name,
              extractedText: text.slice(0, 2000),
              summaryFacts: `Imported CSV/TSV dataset "${file.name}" with ${parsed.headers.length} columns and ${parsed.rows.length} preview rows.`,
              assumptions: 'Verify source provenance and units before citing in final assessments.',
              entities: [],
              dates: [],
              locations: [],
              tables: [{ title: file.name, headers: parsed.headers, rows: parsed.rows }],
              tags: ['dataset', 'csv'],
              suggestedEvidenceClass: 'Verified fact',
            });
          }
        }
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        setIngestBase64(b64);
        setIngestText('');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRunIngest = async () => {
    if (!ingestText.trim() && !ingestBase64) {
      setIngestError('Upload a PDF, image, CSV, or text document — or paste raw text below first.');
      return;
    }
    setIngestLoading(true);
    setIngestError(null);
    try {
      const resp = await fetch('/api/ai/ingest-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: ingestFileName || 'Uploaded Note',
          mimeType: ingestMimeType || 'text/plain',
          textContent: ingestText.trim() || undefined,
          fileBase64: ingestBase64 || undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setIngestError(data.error || 'Document extraction failed.');
      } else {
        setIngestResult(data);
        onNotify(`Extracted structured metadata from "${ingestFileName || 'document'}".`);
      }
    } catch {
      setIngestError('Network error calling the document ingestion endpoint.');
    } finally {
      setIngestLoading(false);
    }
  };

  const handleSaveIngestedItem = () => {
    if (!ingestResult) return;
    const isPdf = ingestMimeType.includes('pdf') || ingestFileName.toLowerCase().endsWith('.pdf');
    const isImg = ingestMimeType.startsWith('image/');
    onAddItem({
      title: ingestResult.title || ingestFileName || 'Ingested Document',
      countryId: ingestCountryId || undefined,
      projectTag: 'Document Ingestion',
      itemType: isPdf ? 'PDF Ref' : isImg ? 'Image Ref' : 'Document',
      evidenceClass: EVIDENCE_CLASSES.includes(ingestResult.suggestedEvidenceClass)
        ? ingestResult.suggestedEvidenceClass
        : 'Single-source reporting',
      facts: ingestResult.summaryFacts || ingestResult.extractedText.slice(0, 600) || 'Extracted document record.',
      assumptions: ingestResult.assumptions || '',
      competingExplanations: [],
      unansweredQuestion: '',
      sourceUrl: '',
      citationAuthor: ingestFileName || 'Uploaded Document',
      citationYear: String(new Date().getFullYear()),
      tags: ingestResult.tags.length > 0 ? ingestResult.tags : ['ingested'],
      extractedEntities: ingestResult.entities,
      extractedDates: ingestResult.dates,
      extractedLocations: ingestResult.locations,
      extractedTables: ingestResult.tables,
      rawExcerpt: ingestResult.extractedText.slice(0, 1200),
    });
    onNotify(`Saved "${ingestResult.title}" with extracted entities & tables to archive.`);
    setTab('archive');
  };

  const handleRunSemanticSearch = async (useDeepAi: boolean) => {
    const q = semQuery.trim();
    if (q.length < 3) {
      setSemError('Enter at least 3 characters for semantic passage search.');
      return;
    }
    setSemError(null);
    const local = semanticPassageSearch(q, items, 10);
    setSemLocalHits(local);
    if (!useDeepAi) return;

    setSemLoading(true);
    try {
      const resp = await fetch('/api/ai/semantic-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          items: items.slice(0, 40).map((it) => ({
            id: it.id,
            title: it.title,
            facts: it.facts,
            assumptions: it.assumptions,
            tags: it.tags,
            rawExcerpt: it.rawExcerpt,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setSemError(data.error || 'Semantic search failed.');
      } else {
        setSemAiHits(Array.isArray(data.results) ? data.results : []);
      }
    } catch {
      setSemError('Network error running deep semantic search.');
    } finally {
      setSemLoading(false);
    }
  };

  const evidenceDist = countByEvidenceClass(items);
  const verifiedTotal = evidenceDist['Verified fact'] ?? 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <SectionMasthead
        kicker="Module 09 · Evidence Archive · Provenance & Audit"
        title="Research Library & Notebook"
        description="Separate verified facts from assumptions, track competing explanations, ingest OCR documents, run semantic searches, and maintain a complete change audit trail."
        actions={
          tab === 'archive' ? (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              New Record
            </button>
          ) : undefined
        }
        graphic={
          <SegmentedDistributionGraphic
            title="Evidence Classification"
            dark
            segments={[
              { label: 'Verified', value: evidenceDist['Verified fact'] ?? 0, color: '#0F6C7A' },
              { label: 'Corroborated', value: evidenceDist['Multiple-source corroboration'] ?? 0, color: '#5EEAD4' },
              { label: 'Single Source', value: evidenceDist['Single-source reporting'] ?? 0, color: '#D97706' },
              { label: 'Inference', value: evidenceDist['Analytical inference'] ?? 0, color: '#64748B' },
            ]}
          />
        }
        metrics={[
          { label: 'Archive Records', value: items.length, detail: 'Total cataloged notes' },
          { label: 'Verified Facts', value: verifiedTotal, detail: 'Primary-source backed', tone: 'emerald' },
          { label: 'Audit Entries', value: auditLog.length, detail: 'Provenance log entries', tone: 'teal' },
          { label: 'Open Repositories', value: OPEN_DATA_RESOURCES.length, detail: 'Connected public sources' },
        ]}
      />

      <div
        role="tablist"
        aria-label="Research library sections"
        className="inline-flex flex-wrap items-center gap-1 bg-[#EAECEF] p-1 rounded-lg"
      >
        {(
          [
            { id: 'archive', label: `Archive & Notes (${items.length})` },
            { id: 'ingest', label: 'Ingest & OCR' },
            { id: 'assistant', label: 'Semantic Search & Assistant' },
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
              <AiAutofillBar
                kind="research"
                placeholder="Paste a rough note or topic to auto-fill record..."
                seedPrompt={title}
                onNotify={onNotify}
                onFill={(f) => {
                  if (typeof f.title === 'string') setTitle(f.title);
                  if (typeof f.source === 'string') setProjectTag(f.source);
                  if (typeof f.sourceUrl === 'string' && f.sourceUrl.startsWith('http')) {
                    setSourceUrl(f.sourceUrl);
                  }
                  if (typeof f.citationAuthor === 'string') setAuthor(f.citationAuthor);
                  if (typeof f.citationYear === 'string') setYear(f.citationYear);
                  if (typeof f.evidenceClass === 'string' && EVIDENCE_CLASSES.includes(f.evidenceClass as EvidenceClass)) {
                    setEvidenceClass(f.evidenceClass as EvidenceClass);
                  }
                  if (Array.isArray(f.tags)) {
                    setTags(f.tags.filter((t): t is string => typeof t === 'string').join(', '));
                  }
                  if (typeof f.summary === 'string') setFacts(f.summary);
                }}
              />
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
              {formAiError && (
                <div role="alert" className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                  {formAiError}
                </div>
              )}
              {formAiSummary && (
                <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-950">
                  <span className="font-semibold">AI Assumptions Review:</span> {formAiSummary}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                >
                  Save Research Record
                </button>
                <button
                  type="button"
                  disabled={formAiLoading}
                  onClick={handleAnalyzeFormAssumptions}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium"
                >
                  {formAiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-[#6FD0DF]" />
                  )}
                  {formAiLoading ? 'Analyzing...' : 'Generate Assumptions & Hypotheses with AI'}
                </button>
              </div>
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

          {(() => {
            const contradictions = detectContradictions(filtered);
            if (contradictions.length === 0) return null;
            return (
              <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 space-y-2">
                <p className="text-xs font-semibold text-amber-900">
                  Contradiction Check · {contradictions.length} potential conflict(s) detected
                </p>
                <div className="space-y-1.5">
                  {contradictions.slice(0, 4).map((c) => (
                    <div
                      key={c.id}
                      className="text-xs text-amber-900/90 flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                    >
                      <span
                        className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          c.severity === 'High'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {c.severity}
                      </span>
                      <span className="font-medium">{c.itemATitle}</span>
                      <span className="text-amber-700">vs.</span>
                      <span className="font-medium">{c.itemBTitle}</span>
                      <span className="text-amber-800/80">— {c.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="space-y-4">
            {filtered.map((item) => (
              <article
                key={item.id}
                className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
              >
                {(() => {
                  const freshness = assessSourceFreshness(item.updatedAt || item.createdAt);
                  const reliability = computeEvidenceReliabilityScore(item.evidenceClass, item.sourceUrl || item.citationAuthor, freshness);
                  const missingProv = computeMissingProvenance({
                    source: item.sourceUrl?.trim() || item.projectTag?.trim() || 'Unrecorded',
                    dateStr: item.citationYear?.trim() || item.updatedAt?.slice(0, 10) || '',
                    author: item.citationAuthor,
                  });
                  const freshClass =
                    freshness.tone === 'emerald'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : freshness.tone === 'amber'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : freshness.tone === 'red'
                          ? 'bg-red-50 text-red-800 border-red-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200';
                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {countryName(item.countryId)} · {item.itemType} · {item.projectTag} ·{' '}
                            <span className="font-medium text-[#0F4C5C]">{item.evidenceClass}</span>
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10px] font-mono">
                            <span className={`px-1.5 py-0.5 rounded border ${freshClass}`}>
                              {freshness.label}
                              {freshness.ageDays !== null ? ` (${freshness.ageDays}d)` : ''}
                            </span>
                            <span className="px-1.5 py-0.5 rounded border border-[#0F4C5C]/20 bg-[#0F4C5C]/5 text-[#0F4C5C]">
                              Reliability {reliability.score}/100 ({reliability.band})
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded border ${
                                missingProv.length === 0
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-900'
                              }`}
                            >
                              {missingProv.length === 0
                                ? 'Provenance Complete'
                                : `Missing: ${missingProv.join(', ')}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cit = formatProvenanceCitation(item);
                                navigator.clipboard?.writeText(cit).catch(() => {});
                                onNotify('Copied formatted provenance citation.');
                              }}
                              className="px-1.5 py-0.5 rounded border border-[#E2E6EA] bg-white text-slate-600 hover:text-slate-900"
                            >
                              Copy Citation
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          {onSendToInvestigation && (
                            <button
                              type="button"
                              onClick={() => onSendToInvestigation(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border border-[#0F4C5C] bg-[#0F4C5C] text-white hover:bg-[#0A3642] whitespace-nowrap"
                            >
                              <Plus className="h-3 w-3" />
                              Send to Investigation
                            </button>
                          )}
                          <InlineTranslateButton
                            text={`${item.title}\n\nFacts: ${item.facts}\nAssumptions: ${item.assumptions}`}
                            compact
                            onNotify={onNotify}
                          />
                          <button
                            type="button"
                            disabled={cardAiLoadingId === item.id}
                            onClick={() => handleStressTestCard(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border border-[#0F4C5C]/30 bg-white text-[#0F4C5C] hover:bg-[#0F4C5C]/5 disabled:opacity-60 whitespace-nowrap"
                          >
                            {cardAiLoadingId === item.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            {cardAiLoadingId === item.id ? 'Checking...' : 'Stress-Test Assumptions'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            aria-label={`Delete record ${item.title}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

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

                {((item.extractedEntities && item.extractedEntities.length > 0) ||
                  (item.extractedDates && item.extractedDates.length > 0) ||
                  (item.extractedLocations && item.extractedLocations.length > 0)) && (
                  <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded-md p-3 space-y-2 text-[11px]">
                    <p className="font-semibold text-slate-700">Extracted Document Metadata</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(item.extractedEntities ?? []).slice(0, 8).map((ent, idx) => (
                        <span
                          key={`ent-${idx}`}
                          className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-900"
                        >
                          {ent.name} <span className="opacity-70">({ent.type})</span>
                        </span>
                      ))}
                      {(item.extractedDates ?? []).slice(0, 6).map((dt, idx) => (
                        <span
                          key={`dt-${idx}`}
                          className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-mono"
                        >
                          {dt}
                        </span>
                      ))}
                      {(item.extractedLocations ?? []).slice(0, 6).map((loc, idx) => (
                        <span
                          key={`loc-${idx}`}
                          className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700"
                        >
                          {loc}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {item.extractedTables && item.extractedTables.length > 0 && (
                  <div className="space-y-2">
                    {item.extractedTables.slice(0, 2).map((tbl, tidx) => (
                      <div key={tidx} className="border border-[#E2E6EA] rounded-md overflow-x-auto">
                        <p className="px-3 py-1.5 bg-[#F8FAFC] border-b border-[#E2E6EA] text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                          <Table2 className="h-3.5 w-3.5 text-[#0F4C5C]" />
                          {tbl.title}
                        </p>
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 border-b border-[#E2E6EA]">
                            <tr>
                              {tbl.headers.map((h, hi) => (
                                <th key={hi} className="py-1.5 px-2.5 font-semibold text-slate-600">
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tbl.rows.slice(0, 6).map((row, ri) => (
                              <tr key={ri}>
                                {row.map((cell, ci) => (
                                  <td key={ci} className="py-1.5 px-2.5 text-slate-700 font-mono">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                )}

                {cardAiErrorById[item.id] && (
                  <div role="alert" className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                    {cardAiErrorById[item.id]}
                  </div>
                )}

                {cardAiById[item.id] && (
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-300 space-y-2 text-xs">
                    <AiDraftNotice compact isAiGeneratedFallback />
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-[#0F4C5C]" />
                        AI Assumptions &amp; Competing Hypotheses Audit · Suggested Class:{' '}
                        <span className="text-[#0F4C5C]">
                          {cardAiById[item.id].suggestedEvidenceClass}
                        </span>
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setCardAiById((prev) => {
                            const next = { ...prev };
                            delete next[item.id];
                            return next;
                          })
                        }
                        className="text-[11px] text-slate-500 hover:text-slate-800"
                      >
                        Clear
                      </button>
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      {cardAiById[item.id].critiqueSummary}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <p className="font-semibold text-amber-900 mb-0.5">Hidden Assumptions</p>
                        <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                          {cardAiById[item.id].hiddenAssumptions.map((a, idx) => (
                            <li key={idx}>{a}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900 mb-0.5">Competing Hypotheses</p>
                        <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                          {cardAiById[item.id].competingExplanations.map((exp, idx) => (
                            <li key={idx}>{exp}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                    {cardAiById[item.id].unansweredQuestions.length > 0 && (
                      <div>
                        <p className="font-semibold text-slate-800 mb-0.5">Priority Questions</p>
                        <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                          {cardAiById[item.id].unansweredQuestions.map((uq, idx) => (
                            <li key={idx}>{uq}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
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

      {tab === 'ingest' && (
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-5 max-w-5xl">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
              <FileUp className="h-4 w-4 text-[#0F4C5C]" />
              Document Ingestion, OCR &amp; Structured Extraction
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Upload PDF reports, DOCX/TXT/Markdown notes, CSV/TSV datasets, or scanned images
              (PNG/JPG/WEBP). Extracts OCR text, tables, named entities, dates, locations, and
              source-ready facts directly into your Research Archive.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="md:col-span-2 flex flex-col items-center justify-center border-2 border-dashed border-[#CBD5E1] hover:border-[#0F4C5C] rounded-lg p-6 bg-[#F8FAFC] cursor-pointer transition-colors">
              <FileUp className="h-6 w-6 text-[#0F4C5C] mb-2" />
              <span className="text-xs font-semibold text-slate-800">
                {ingestFileName || 'Click to upload PDF, CSV, TXT, MD, or scanned image'}
              </span>
              <span className="text-[11px] text-slate-500 mt-1">
                {ingestMimeType ? `${ingestMimeType} ready` : 'Supports OCR & table extraction'}
              </span>
              <input
                type="file"
                accept=".pdf,.txt,.md,.csv,.tsv,.json,.doc,.docx,image/*"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700">Link to Country</span>
                <select
                  value={ingestCountryId}
                  onChange={(e) => setIngestCountryId(e.target.value)}
                  className="w-full text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2 bg-white"
                >
                  <option value="">Global / Multi-country</option>
                  {countries.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={ingestLoading}
                onClick={handleRunIngest}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium"
              >
                {ingestLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {ingestLoading ? 'Extracting & OCR...' : 'Extract Entities, Tables & Facts'}
              </button>
            </div>
          </div>

          <textarea
            rows={4}
            value={ingestText}
            onChange={(e) => setIngestText(e.target.value)}
            placeholder="Or paste raw report text, news transcript, or CSV rows directly here..."
            aria-label="Raw document text"
            className="w-full text-xs font-mono border border-[#E2E6EA] rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />

          {ingestError && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
              {ingestError}
            </div>
          )}

          {ingestResult && (
            <div className="border border-[#0F4C5C]/25 bg-[#F8FAFC] rounded-lg p-5 space-y-4">
              <AiDraftNotice compact isAiGeneratedFallback />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    {ingestResult.title}
                  </h3>
                  <p className="text-[11px] text-[#0F4C5C] font-medium">
                    Suggested class: {ingestResult.suggestedEvidenceClass}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveIngestedItem}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1220] hover:bg-slate-800 text-white text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save to Research Archive
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-white border border-[#E2E6EA] rounded-md p-3">
                  <p className="font-semibold text-slate-800 mb-1">Extracted Facts</p>
                  <p className="text-slate-600 leading-relaxed">{ingestResult.summaryFacts}</p>
                </div>
                <div className="bg-white border border-[#E2E6EA] rounded-md p-3">
                  <p className="font-semibold text-slate-800 mb-1">Assumptions / Notes</p>
                  <p className="text-slate-600 leading-relaxed">{ingestResult.assumptions || 'None flagged.'}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {ingestResult.entities.map((ent, idx) => (
                  <span key={`ie-${idx}`} className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-900">
                    {ent.name} ({ent.type})
                  </span>
                ))}
                {ingestResult.dates.map((dt, idx) => (
                  <span key={`id-${idx}`} className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-mono">
                    {dt}
                  </span>
                ))}
                {ingestResult.locations.map((loc, idx) => (
                  <span key={`il-${idx}`} className="px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700">
                    {loc}
                  </span>
                ))}
              </div>

              {ingestResult.tables.length > 0 && (
                <div className="space-y-2">
                  {ingestResult.tables.map((tbl, tidx) => (
                    <div key={tidx} className="bg-white border border-[#E2E6EA] rounded-md overflow-x-auto">
                      <p className="px-3 py-1.5 bg-slate-50 border-b border-[#E2E6EA] text-[11px] font-semibold text-slate-700">
                        {tbl.title} ({tbl.rows.length} rows)
                      </p>
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 border-b border-[#E2E6EA]">
                          <tr>
                            {tbl.headers.map((h, hi) => (
                              <th key={hi} className="py-1.5 px-2.5 font-semibold text-slate-600">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {tbl.rows.slice(0, 10).map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci} className="py-1.5 px-2.5 text-slate-700 font-mono">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'assistant' && (
        <div className="space-y-5 max-w-5xl">
          {/* Semantic Passage Search returning exact ranked cited passages */}
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-slate-900 flex items-center gap-2">
                <Search className="h-4 w-4 text-[#0F4C5C]" />
                Semantic Passage Search
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Search across {items.length} research record(s) and return exact ranked, cited
                passages — not just summaries. Run instant local ranking or deep semantic ranking.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={semQuery}
                onChange={(e) => setSemQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleRunSemanticSearch(false);
                  }
                }}
                placeholder="e.g. hydropower export dependence seasonal shortage transmission"
                aria-label="Semantic passage query"
                className="flex-1 min-w-[240px] text-sm border border-[#E2E6EA] rounded-lg px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
              <button
                type="button"
                onClick={() => handleRunSemanticSearch(false)}
                className="px-3.5 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
              >
                Rank Passages
              </button>
              <button
                type="button"
                disabled={semLoading}
                onClick={() => handleRunSemanticSearch(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
              >
                {semLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#6FD0DF]" />}
                Deep Semantic Rank
              </button>
            </div>

            {semError && (
              <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {semError}
              </div>
            )}

            {semAiHits.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <AiDraftNotice compact isAiGeneratedFallback />
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#0F4C5C]">
                  Deep Semantic Passages ({semAiHits.length})
                </p>
                {semAiHits.map((hit, idx) => (
                  <div key={`${hit.itemId}-${idx}`} className="border border-[#0F4C5C]/25 bg-[#F8FAFC] rounded-md p-3.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{hit.title}</span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#0F4C5C] text-white">
                        {hit.relevanceScore}/100
                      </span>
                    </div>
                    <blockquote className="pl-3 border-l-2 border-[#0F4C5C] text-slate-700 italic leading-relaxed">
                      &ldquo;{hit.passage}&rdquo;
                    </blockquote>
                    <p className="text-[11px] text-slate-500">{hit.reason}</p>
                  </div>
                ))}
              </div>
            )}

            {semLocalHits.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                  Ranked Cited Passages ({semLocalHits.length})
                </p>
                {semLocalHits.map((hit) => (
                  <div key={hit.itemId} className="border border-[#E2E6EA] rounded-md p-3.5 space-y-1.5 text-xs bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900">{hit.title}</span>
                        <span className="ml-2 text-[11px] text-[#0F4C5C]">{hit.evidenceClass}</span>
                      </div>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                        Match {hit.score}%
                      </span>
                    </div>
                    <blockquote className="pl-3 border-l-2 border-slate-300 text-slate-700 leading-relaxed">
                      &ldquo;{hit.passage}&rdquo;
                    </blockquote>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        Citation: {hit.citationAuthor} ({hit.citationYear}) · Matched: {hit.matchedTerms.join(', ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const cit = `${hit.citationAuthor} (${hit.citationYear}). "${hit.title}" — "${hit.passage}"`;
                          navigator.clipboard?.writeText(cit).catch(() => {});
                          onNotify('Copied cited passage.');
                        }}
                        className="text-[#0F4C5C] hover:underline font-medium"
                      >
                        Copy Passage Citation
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-5">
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
              <div className="space-y-2.5">
                <AiDraftNotice compact isAiGeneratedFallback />
                <div className="p-5 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {aiAnswer}
                </div>
              </div>
            )}
          </div>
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
