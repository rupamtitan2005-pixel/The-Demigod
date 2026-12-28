import { useState } from 'react';
import { Download, FileDown, Phone, Plus, Trash2, Video } from 'lucide-react';
import type {
  CaseNote,
  CaseStatus,
  HumintSource,
  IntelCase,
  MapPin,
  NewsDispatch,
} from '../types/intel';
import { getAgentById } from '../data/seedData';
import { formatCaseMarkdown, getAdmiraltyCode } from '../utils/admiralty';
import { downloadTextFile } from '../utils/storage';
import { downloadReportPdf, type PdfReportSection } from '../utils/pdf';
import { formatCoordPair } from '../utils/geo';
import { formatIstDateTime } from '../utils/time';
import type { CommsHubContext } from './LiveCommsModal';
import { InlineTranslateButton } from './InlineTranslateButton';
import { SectionMasthead, SegmentedDistributionGraphic } from './ExecutiveGraphics';

interface CasesViewProps {
  cases: IntelCase[];
  activeCaseId: string;
  pins: MapPin[];
  humintSources: HumintSource[];
  dispatches: NewsDispatch[];
  onSelectCase: (caseId: string) => void;
  onUpdateStatus: (caseId: string, status: CaseStatus) => void;
  onAddNote: (caseId: string, category: CaseNote['category'], text: string) => void;
  onDeleteNote: (caseId: string, noteId: string) => void;
  onDeleteCase: (caseId: string) => void;
  onOpenNewCase: () => void;
  onGoToMaps: () => void;
  onOpenComms: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
}

export function CasesView({
  cases,
  activeCaseId,
  pins,
  humintSources,
  dispatches,
  onSelectCase,
  onUpdateStatus,
  onAddNote,
  onDeleteNote,
  onDeleteCase,
  onOpenNewCase,
  onGoToMaps,
  onOpenComms,
  onNotify,
}: CasesViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | CaseStatus>('all');
  const [noteCategory, setNoteCategory] = useState<CaseNote['category']>('Field Note');
  const [noteText, setNoteText] = useState('');
  const [confirmDeleteCaseId, setConfirmDeleteCaseId] = useState<string | null>(null);

  const filteredCases =
    statusFilter === 'all' ? cases : cases.filter((c) => c.status === statusFilter);
  const selectedCase =
    cases.find((c) => c.id === activeCaseId) ?? filteredCases[0] ?? cases[0] ?? null;

  const casePins = selectedCase ? pins.filter((p) => p.caseId === selectedCase.id) : [];
  const caseSources = selectedCase
    ? humintSources.filter((s) => s.caseId === selectedCase.id)
    : [];
  const caseDispatches = selectedCase
    ? dispatches.filter((d) => d.caseId === selectedCase.id)
    : [];

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !noteText.trim()) return;
    onAddNote(selectedCase.id, noteCategory, noteText.trim());
    setNoteText('');
    onNotify('Added entry to case log.');
  };

  const handleExportMd = () => {
    if (!selectedCase) return;
    const md = formatCaseMarkdown(selectedCase, casePins, caseSources, caseDispatches);
    downloadTextFile(`${selectedCase.code.toLowerCase()}-dossier.md`, md, 'text/markdown');
    onNotify(`Downloaded ${selectedCase.code} Markdown dossier.`);
  };

  const handleExportJson = () => {
    if (!selectedCase) return;
    const payload = {
      case: selectedCase,
      pins: casePins,
      humintSources: caseSources,
      newsDispatches: caseDispatches,
      exportedAt: new Date().toISOString(),
    };
    downloadTextFile(
      `${selectedCase.code.toLowerCase()}-dossier.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    onNotify(`Downloaded ${selectedCase.code} JSON package.`);
  };

  const handleExportPdf = () => {
    if (!selectedCase) return;
    const sections: PdfReportSection[] = [
      {
        heading: 'Case Overview',
        body: [
          `Code: ${selectedCase.code} | Status: ${selectedCase.status} | Priority: ${selectedCase.priority}`,
          `Region: ${selectedCase.region} | Last Updated: ${selectedCase.updatedAt}`,
          '',
          selectedCase.summary,
        ].join('\n'),
      },
      {
        heading: `Case Log Notes (${selectedCase.notes.length})`,
        body:
          selectedCase.notes.length > 0
            ? selectedCase.notes
                .map((n) => {
                  const author = getAgentById(n.authorId)?.name ?? n.authorId;
                  return `[${n.timestamp} | ${n.category} | ${author}]\n${n.text}`;
                })
                .join('\n\n')
            : 'No log notes recorded for this case.',
      },
      {
        heading: `Linked GEOINT Pins (${casePins.length})`,
        body:
          casePins.length > 0
            ? casePins
                .map(
                  (p) =>
                    `${p.title} (${p.category}) — ${formatCoordPair(p.lat, p.lng)}\nConfidence: ${p.confidence}\n${p.notes || 'No notes.'}`
                )
                .join('\n\n')
            : 'No GEOINT pins linked to this case.',
      },
      {
        heading: `HUMINT Sources (${caseSources.length})`,
        body:
          caseSources.length > 0
            ? caseSources
                .map(
                  (s) =>
                    `${s.codename} — Admiralty ${getAdmiraltyCode(s.reliability, s.credibility)} (${s.reliability}/${s.credibility})\n${s.debriefSummary}`
                )
                .join('\n\n')
            : 'No HUMINT sources linked to this case.',
      },
      {
        heading: `Linked News Dispatches (${caseDispatches.length})`,
        body:
          caseDispatches.length > 0
            ? caseDispatches
                .map(
                  (d) =>
                    `${d.query} (${d.region || 'Global'} · ${formatIstDateTime(d.generatedAt)})\n${d.summary}`
                )
                .join('\n\n')
            : 'No news dispatches saved to this case.',
      },
    ];

    downloadReportPdf(
      `${selectedCase.code.toLowerCase()}-dossier.pdf`,
      selectedCase.title,
      sections,
      `Meridian Desk · Case Dossier (${selectedCase.code})`
    );
    onNotify(`Downloaded ${selectedCase.code} PDF dossier.`);
  };

  const highPriorityCount = cases.filter((c) => c.priority === 'High' && c.status !== 'Archived').length;
  const activeCount = cases.filter((c) => c.status === 'Active').length;
  const reviewCount = cases.filter((c) => c.status === 'Review').length;
  const archivedCount = cases.filter((c) => c.status === 'Archived').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <SectionMasthead
        kicker="Operations · Active Investigation Dossiers"
        title="Case Dossiers"
        description="Organize analytical notes, linked geospatial pins, source evaluations, and export structured briefing packages for each investigation."
        actions={
          <button
            type="button"
            onClick={onOpenNewCase}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New Case Dossier
          </button>
        }
        graphic={
          <SegmentedDistributionGraphic
            title="Case Status Mix"
            dark
            segments={[
              { label: 'Active', value: activeCount, color: '#0F6C7A' },
              { label: 'Review', value: reviewCount, color: '#D97706' },
              { label: 'High Priority', value: highPriorityCount, color: '#B91C1C' },
              { label: 'Archived', value: archivedCount, color: '#64748B' },
            ]}
          />
        }
        metrics={[
          { label: 'Total Cases', value: cases.length, detail: `${activeCount} active investigations` },
          { label: 'High Priority', value: highPriorityCount, detail: 'Open priority desks', tone: highPriorityCount > 0 ? 'crimson' : 'default' },
          { label: 'Linked Pins', value: pins.length, detail: 'Geospatial references', tone: 'teal' },
          { label: 'HUMINT & News', value: `${humintSources.length} / ${dispatches.length}`, detail: 'Sources / saved dispatches' },
        ]}
      />

      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start w-fit">
        {(['all', 'Active', 'Review', 'Archived'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
              statusFilter === st
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Case List */}
        <aside className="lg:col-span-4 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E6EA] flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900">
              Investigations ({filteredCases.length})
            </span>
            <button
              type="button"
              onClick={onOpenNewCase}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C] hover:underline"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
          </div>
          {filteredCases.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No cases match this status filter.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E6EA]">
              {filteredCases.map((c) => {
                const selected = selectedCase?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCase(c.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      selected ? 'bg-[#0F4C5C]/5' : 'hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900 leading-snug">{c.title}</p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      {c.code} · {c.status} · {c.priority}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">{c.region}</p>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Case Detail */}
        <div className="lg:col-span-8 space-y-6">
          {!selectedCase ? (
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-10 text-center space-y-3">
              <p className="text-sm text-slate-600">Select or create an investigation case.</p>
              <button
                type="button"
                onClick={onOpenNewCase}
                className="px-4 py-2 rounded-lg bg-[#0F4C5C] text-white text-sm font-medium"
              >
                Create First Case
              </button>
            </div>
          ) : (
            <>
              <section className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-mono text-xs text-[#0F4C5C] tabular-nums">
                      {selectedCase.code} · {selectedCase.region} · Updated {selectedCase.updatedAt}
                    </p>
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {selectedCase.title}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                      {selectedCase.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="Case status"
                      value={selectedCase.status}
                      onChange={(e) =>
                        onUpdateStatus(selectedCase.id, e.target.value as CaseStatus)
                      }
                      className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
                    >
                      <option value="Active">Active</option>
                      <option value="Review">Review</option>
                      <option value="Archived">Archived</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-semibold text-[#0F4C5C]"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMd}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      MD
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenComms({
                          roomLabel: `${selectedCase.code}-voice`,
                          initialTab: 'call',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-xs font-medium text-[#0F4C5C]"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      Call
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenComms({
                          roomLabel: selectedCase.code,
                          initialTab: 'video',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#0B1220] hover:bg-slate-800 text-white text-xs font-medium"
                    >
                      <Video className="h-3.5 w-3.5 text-[#6FD0DF]" />
                      Video Room
                    </button>
                    {confirmDeleteCaseId === selectedCase.id ? (
                      <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-red-200 bg-red-50">
                        <span className="text-[11px] font-medium text-red-800">Delete?</span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteCase(selectedCase.id);
                            setConfirmDeleteCaseId(null);
                            onNotify(`Deleted case ${selectedCase.code}.`);
                          }}
                          className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCaseId(null)}
                          className="px-1.5 py-0.5 rounded text-[11px] text-slate-600 hover:bg-white"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCaseId(selectedCase.id)}
                        aria-label={`Delete case ${selectedCase.title}`}
                        title={`Delete case ${selectedCase.code}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded border border-transparent hover:border-red-200 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <InlineTranslateButton
                  label="Translate Case Summary"
                  text={`${selectedCase.title}\n\n${selectedCase.summary}`}
                  onNotify={onNotify}
                />

                {/* Linked Totals Row */}
                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-[#E2E6EA] text-xs">
                  <div>
                    <p className="text-slate-500">Linked Pins</p>
                    <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {casePins.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">HUMINT Sources</p>
                    <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {caseSources.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">News Dispatches</p>
                    <p className="mt-0.5 font-mono text-base font-semibold text-slate-900 tabular-nums">
                      {caseDispatches.length}
                    </p>
                  </div>
                </div>
              </section>

              {/* Chronological Evidence & Notes Log */}
              <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E2E6EA]">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Case Notes &amp; Evidence Log ({selectedCase.notes.length})
                  </h3>
                </div>

                <form
                  onSubmit={handleAddNote}
                  className="p-4 border-b border-[#E2E6EA] bg-[#F8F9FA] flex flex-col sm:flex-row gap-2.5"
                >
                  <select
                    aria-label="Note category"
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value as CaseNote['category'])}
                    className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2 shrink-0"
                  >
                    <option value="Field Note">Field Note</option>
                    <option value="Imagery Review">Imagery Review</option>
                    <option value="Source Debrief">Source Debrief</option>
                    <option value="OSINT Find">OSINT Find</option>
                    <option value="News Clip">News Clip</option>
                  </select>
                  <input
                    type="text"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    aria-label="New case note"
                    placeholder="Record observation, verification step, or finding..."
                    className="flex-1 text-sm bg-white border border-[#E2E6EA] rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    Log Entry
                  </button>
                </form>

                {selectedCase.notes.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No entries logged yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E2E6EA]">
                    {selectedCase.notes.map((n) => {
                      const author = getAgentById(n.authorId);
                      return (
                        <div key={n.id} className="p-4 flex items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-semibold text-slate-900">{n.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>{author.name}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{n.timestamp}</span>
                            </div>
                            <p className="text-sm text-slate-700 leading-relaxed">{n.text}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteNote(selectedCase.id, n.id);
                              onNotify('Deleted case note.');
                            }}
                            aria-label={`Delete ${n.category} note`}
                            title="Delete note"
                            className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Linked Map Pins & Sources */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E2E6EA] flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-900">Linked Map Pins</h3>
                    <button
                      type="button"
                      onClick={onGoToMaps}
                      className="text-xs font-medium text-[#0F4C5C] hover:underline"
                    >
                      Open map
                    </button>
                  </div>
                  <div className="divide-y divide-[#E2E6EA]">
                    {casePins.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500">No pins attached.</p>
                    ) : (
                      casePins.map((p) => (
                        <div key={p.id} className="p-3.5 text-xs">
                          <p className="font-medium text-slate-900">{p.title}</p>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {p.category} · {formatCoordPair(p.lat, p.lng)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#E2E6EA]">
                    <h3 className="text-xs font-semibold text-slate-900">Linked HUMINT Sources</h3>
                  </div>
                  <div className="divide-y divide-[#E2E6EA]">
                    {caseSources.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500">No sources attached.</p>
                    ) : (
                      caseSources.map((s) => (
                        <div key={s.id} className="p-3.5 text-xs">
                          <p className="font-mono font-semibold text-slate-900">
                            {s.codename}{' '}
                            <span className="text-[#0F4C5C] font-normal">
                              ({getAdmiraltyCode(s.reliability, s.credibility)})
                            </span>
                          </p>
                          <p className="mt-0.5 text-slate-600 line-clamp-2">{s.debriefSummary}</p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
