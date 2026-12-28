import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  EVIDENCE_CLASSES,
  type CountryProfile,
  type EvidenceClass,
  type TimelineCategory,
  type TimelineEvent,
} from '../types/intel';
import { AiAutofillBar } from './AiAutofillBar';
import { SectionMasthead, TimelineCadenceGraphic } from './ExecutiveGraphics';

interface TimelineViewProps {
  events: TimelineEvent[];
  countries: CountryProfile[];
  onAddEvent: (ev: Omit<TimelineEvent, 'id'>) => void;
  onDeleteEvent: (id: string) => void;
  onNotify: (msg: string) => void;
}

const CATEGORIES: TimelineCategory[] = [
  'Political',
  'Economic',
  'Diplomatic',
  'Infrastructure',
  'Security',
  'Environmental',
];

export function TimelineView({
  events,
  countries,
  onAddEvent,
  onDeleteEvent,
  onNotify,
}: TimelineViewProps) {
  const [countryFilter, setCountryFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [showAdd, setShowAdd] = useState(false);

  const [date, setDate] = useState('2026-12-25');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TimelineCategory>('Diplomatic');
  const [countryId, setCountryId] = useState(countries[0]?.id ?? '');
  const [evidenceClass, setEvidenceClass] = useState<EvidenceClass>('Verified fact');
  const [sourceRef, setSourceRef] = useState('');
  const [description, setDescription] = useState('');

  const filtered = [...events]
    .filter((ev) => {
      if (countryFilter !== 'all' && ev.countryId !== countryFilter) return false;
      if (catFilter !== 'all' && ev.category !== catFilter) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const countryName = (id?: string) =>
    countries.find((c) => c.id === id)?.name ?? 'Global';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date.trim()) return;
    onAddEvent({
      date: date.trim(),
      title: title.trim(),
      category,
      countryId: countryId || undefined,
      description: description.trim() || 'Recorded chronological development.',
      evidenceClass,
      sourceRef: sourceRef.trim() || 'Desk entry',
    });
    setTitle('');
    setDescription('');
    setSourceRef('');
    setShowAdd(false);
    onNotify(`Logged timeline event: ${title.trim()}.`);
  };

  const verifiedEvents = events.filter((e) => e.evidenceClass === 'Verified fact').length;
  const distinctCountries = new Set(events.map((e) => e.countryId)).size;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <SectionMasthead
        kicker="Operations · Chronological Event Log"
        title="Historical Timeline Engine"
        description="Track political, economic, diplomatic, infrastructure, security, and environmental developments chronologically with explicit evidence classifications."
        actions={
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Event
          </button>
        }
        graphic={
          <TimelineCadenceGraphic
            dates={events.map((e) => e.date)}
            caption="Logged Event Cadence"
            barColor="#5EEAD4"
          />
        }
        metrics={[
          { label: 'Total Events', value: events.length, detail: 'Chronological entries' },
          { label: 'Verified Facts', value: verifiedEvents, detail: 'Primary-source backed', tone: 'emerald' },
          { label: 'Countries Covered', value: distinctCountries, detail: `of ${countries.length} dossiers`, tone: 'teal' },
          { label: 'Active Domains', value: new Set(events.map((e) => e.category)).size, detail: 'of 6 categories' },
        ]}
      />

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
        >
          <h2 className="font-display text-sm font-semibold text-slate-900">
            New Timeline Entry
          </h2>
          <AiAutofillBar
            kind="timeline"
            placeholder="Describe event (e.g. Suez transit agreement signed Dec 2026)..."
            seedPrompt={title}
            context={countryName(countryId)}
            onNotify={onNotify}
            onFill={(f) => {
              if (typeof f.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(f.date)) setDate(f.date.slice(0, 10));
              if (typeof f.title === 'string') setTitle(f.title);
              if (typeof f.category === 'string' && CATEGORIES.includes(f.category as TimelineCategory)) {
                setCategory(f.category as TimelineCategory);
              }
              if (typeof f.evidenceClass === 'string' && EVIDENCE_CLASSES.includes(f.evidenceClass as EvidenceClass)) {
                setEvidenceClass(f.evidenceClass as EvidenceClass);
              }
              if (typeof f.sourceRef === 'string') setSourceRef(f.sourceRef);
              if (typeof f.description === 'string') setDescription(f.description);
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Event date"
              className="text-xs font-mono border border-[#E2E6EA] rounded px-2.5 py-2"
            />
            <select
              value={countryId}
              onChange={(e) => setCountryId(e.target.value)}
              aria-label="Event country"
              className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
            >
              <option value="">Global / Multi-country</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TimelineCategory)}
              aria-label="Event category"
              className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={evidenceClass}
              onChange={(e) => setEvidenceClass(e.target.value as EvidenceClass)}
              aria-label="Evidence classification"
              className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
            >
              {EVIDENCE_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Event title"
              aria-label="Event title"
              className="text-sm border border-[#E2E6EA] rounded px-3 py-2"
            />
            <input
              type="text"
              value={sourceRef}
              onChange={(e) => setSourceRef(e.target.value)}
              placeholder="Source reference (e.g. UN Press Release, Port Notice)"
              aria-label="Source reference"
              className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
            />
          </div>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Concise factual summary of the event..."
            aria-label="Event description"
            className="w-full text-sm border border-[#E2E6EA] rounded px-3 py-2"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
          >
            Save Event
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <select
          value={countryFilter}
          onChange={(e) => setCountryFilter(e.target.value)}
          aria-label="Filter timeline by country"
          className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
        >
          <option value="all">All countries</option>
          {countries.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label="Filter timeline by category"
          className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
        >
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-[#E2E6EA] rounded-lg divide-y divide-[#E2E6EA]">
        {filtered.map((ev) => (
          <div
            key={ev.id}
            className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-start gap-4 min-w-0">
              <div className="sm:w-28 shrink-0">
                <p className="font-mono text-xs font-semibold text-[#0F4C5C] tabular-nums">
                  {ev.date}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">{countryName(ev.countryId)}</p>
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="font-display text-sm font-semibold text-slate-900">{ev.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{ev.description}</p>
                <p className="text-[11px] text-slate-500">
                  {ev.category} · {ev.evidenceClass} · Source: {ev.sourceRef}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDeleteEvent(ev.id)}
              aria-label={`Delete event ${ev.title}`}
              className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0 self-start"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            No timeline events match the selected filters.
          </div>
        )}
      </div>
    </div>
  );
}
