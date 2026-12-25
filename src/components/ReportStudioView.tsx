import { useMemo, useState } from 'react';
import { BookMarked, Download, FileText, Printer } from 'lucide-react';
import {
  COUNTRY_PARAMETERS,
  type WorkspaceState,
} from '../types/intel';
import {
  buildWordDocumentHtml,
  pinsAndOverlaysToGeoJson,
  researchItemsToBibtex,
  rowsToCsv,
} from '../utils/research';
import { downloadTextFile } from '../utils/storage';

interface ReportStudioViewProps {
  state: WorkspaceState;
  onNotify: (msg: string) => void;
}

type ReportType =
  | 'Country intelligence report'
  | 'Geopolitical assessment'
  | 'Country comparison report'
  | 'Economic assessment'
  | 'Infrastructure report'
  | 'Strategic risk assessment'
  | 'Historical research report'
  | 'Map collection'
  | 'Executive summary';

const REPORT_TYPES: ReportType[] = [
  'Country intelligence report',
  'Geopolitical assessment',
  'Country comparison report',
  'Economic assessment',
  'Infrastructure report',
  'Strategic risk assessment',
  'Historical research report',
  'Map collection',
  'Executive summary',
];

export function ReportStudioView({ state, onNotify }: ReportStudioViewProps) {
  const [reportType, setReportType] = useState<ReportType>('Country intelligence report');
  const [countryId, setCountryId] = useState<string>(state.countries[0]?.id ?? '');

  const selectedCountry =
    state.countries.find((c) => c.id === countryId) ?? state.countries[0];

  const reportData = useMemo(() => {
    const sections: Array<{ heading: string; body: string }> = [];
    let title: string = reportType;

    if (reportType === 'Country intelligence report' && selectedCountry) {
      title = `${selectedCountry.name} — Country Intelligence Dossier`;
      sections.push({
        heading: 'Executive Overview',
        body: `${selectedCountry.overview}\n\nRegion: ${selectedCountry.region} · Capital: ${selectedCountry.capital} · Confidence: ${selectedCountry.confidenceRating}`,
      });
      if (selectedCountry.indicators.length > 0) {
        sections.push({
          heading: 'Statistical Indicators',
          body: selectedCountry.indicators
            .map((i) => `${i.category} — ${i.label}: ${i.value}${i.unit ? ` (${i.unit})` : ''} [${i.year}, ${i.source}]`)
            .join('\n'),
        });
      }
      for (const meta of COUNTRY_PARAMETERS) {
        const entry = selectedCountry.parameters[meta.key];
        sections.push({
          heading: `${String(meta.index).padStart(2, '0')}. ${meta.label}`,
          body: `${entry.notes || 'Pending research.'}\n[Classification: ${entry.evidenceClass} | Sources: ${entry.sources || 'None cited'}]`,
        });
      }
      sections.push({
        heading: 'Analyst Assessment',
        body: selectedCountry.analystAssessment,
      });
    } else if (reportType === 'Country comparison report') {
      title = 'Global Country Comparison Report';
      for (const c of state.countries) {
        sections.push({
          heading: `${c.name} (${c.isoCode}) — ${c.region}`,
          body: `Confidence: ${c.confidenceRating}\nOverview: ${c.overview}\nEnergy: ${c.parameters.energy.notes}\nTrade: ${c.parameters.trade.notes}\nStrategic Position: ${c.parameters.strategic.notes}`,
        });
      }
    } else if (reportType === 'Economic assessment') {
      title = 'International Economic & Trade Assessment';
      for (const c of state.countries) {
        sections.push({
          heading: c.name,
          body: `Economy: ${c.parameters.economy.notes}\nTrade & Dependencies: ${c.parameters.trade.notes}\nIndicators: ${c.indicators.map((i) => `${i.label}=${i.value}`).join(', ')}`,
        });
      }
    } else if (reportType === 'Infrastructure report') {
      title = 'Global Transportation & Energy Infrastructure Report';
      for (const c of state.countries) {
        sections.push({
          heading: c.name,
          body: `Transport: ${c.parameters.transportation.notes}\nEnergy: ${c.parameters.energy.notes}\nTechnology: ${c.parameters.technology.notes}`,
        });
      }
    } else if (reportType === 'Strategic risk assessment') {
      title = 'Strategic Risk & Dependency Assessment';
      for (const r of state.riskDependencies) {
        const cname = state.countries.find((c) => c.id === r.countryId)?.name ?? 'Global';
        sections.push({
          heading: `${cname} — ${r.subject} (${r.domain})`,
          body: `${r.dependencyOrRisk}\nExposure: ${r.exposure} · Likelihood: ${r.likelihood}\nMitigation / Watch: ${r.mitigationNote}`,
        });
      }
    } else if (reportType === 'Historical research report') {
      title = 'Historical Timeline Research Report';
      const sorted = [...state.timelineEvents].sort((a, b) => a.date.localeCompare(b.date));
      for (const ev of sorted) {
        const cname = state.countries.find((c) => c.id === ev.countryId)?.name ?? 'Global';
        sections.push({
          heading: `${ev.date} — ${ev.title} (${cname})`,
          body: `${ev.description}\nCategory: ${ev.category} · Classification: ${ev.evidenceClass} · Source: ${ev.sourceRef}`,
        });
      }
    } else if (reportType === 'Map collection') {
      title = 'Atlas Map Collection Inventory';
      for (const p of state.pins) {
        sections.push({
          heading: `${p.title} (${p.category})`,
          body: `Coordinates: ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)} · Confidence: ${p.confidence}\nNotes: ${p.notes}`,
        });
      }
    } else {
      title = `${reportType} — Meridian Desk`;
      sections.push({
        heading: 'Workspace Snapshot',
        body: `Countries tracked: ${state.countries.length}\nActive cases: ${state.cases.filter((c) => c.status !== 'Archived').length}\nResearch library records: ${state.researchItems.length}\nMap pins: ${state.pins.length}\nHUMINT sources: ${state.humintSources.length}\nTimeline events: ${state.timelineEvents.length}`,
      });
      for (const c of state.countries) {
        sections.push({
          heading: `${c.name} (${c.region})`,
          body: `${c.parameters.strategic.notes}\nAnalyst Assessment: ${c.analystAssessment}`,
        });
      }
    }

    return { title, sections };
  }, [reportType, selectedCountry, state]);

  const slug = reportData.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48);

  const exportMarkdown = () => {
    const md = [
      `# ${reportData.title}`,
      `Generated by Meridian Desk · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
      '',
      ...reportData.sections.flatMap((s) => [`## ${s.heading}`, '', s.body, '']),
    ].join('\n');
    downloadTextFile(`${slug}.md`, md, 'text/markdown;charset=utf-8');
    onNotify('Exported Markdown report (.md).');
  };

  const exportWord = () => {
    const html = buildWordDocumentHtml(reportData.title, reportData.sections);
    downloadTextFile(`${slug}.doc`, html, 'application/msword;charset=utf-8');
    onNotify('Exported Word-compatible document (.doc).');
  };

  const exportCsv = () => {
    const csv = rowsToCsv(
      ['Section', 'Content'],
      reportData.sections.map((s) => [s.heading, s.body.replace(/\n/g, ' ')])
    );
    downloadTextFile(`${slug}.csv`, csv, 'text/csv;charset=utf-8');
    onNotify('Exported spreadsheet (.csv).');
  };

  const exportJson = () => {
    const payload =
      reportType === 'Map collection'
        ? pinsAndOverlaysToGeoJson(state.pins, state.overlays, reportData.title)
        : reportData;
    downloadTextFile(
      `${slug}.${reportType === 'Map collection' ? 'geojson' : 'json'}`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify(
      reportType === 'Map collection'
        ? 'Exported QGIS/OSM-compatible GeoJSON.'
        : 'Exported structured JSON report.'
    );
  };

  const exportBibtex = () => {
    const bib = researchItemsToBibtex(state.researchItems);
    downloadTextFile('meridian-desk-bibliography.bib', bib, 'text/plain;charset=utf-8');
    onNotify('Exported Zotero-compatible BibTeX (.bib).');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="no-print pb-5 border-b border-[#E2E6EA] space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
          Intelligence Report Studio
        </h1>
        <p className="text-sm text-slate-600">
          Generate institutional reports from live dossiers, map collections, risk matrices, and
          research archives. Export to PDF/Print, Word (.doc), Markdown, CSV, JSON/GeoJSON, or
          Zotero BibTeX.
        </p>
      </div>

      <div className="no-print bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Report Type</span>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value as ReportType)}
              className="w-full text-sm bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
            >
              {REPORT_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {rt}
                </option>
              ))}
            </select>
          </label>

          {reportType === 'Country intelligence report' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Target Country</span>
              <select
                value={countryId}
                onChange={(e) => setCountryId(e.target.value)}
                className="w-full text-sm bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
              >
                {state.countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.isoCode})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E6EA]">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={exportWord}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
          >
            <FileText className="h-3.5 w-3.5" />
            Word (.doc)
          </button>
          <button
            type="button"
            onClick={exportMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            Markdown (.md)
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={exportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            {reportType === 'Map collection' ? 'GeoJSON' : 'JSON'}
          </button>
          <button
            type="button"
            onClick={exportBibtex}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
          >
            <BookMarked className="h-3.5 w-3.5" />
            BibTeX (Zotero)
          </button>
        </div>
      </div>

      {/* Live Printable Report Preview */}
      <article className="print-report bg-white border border-[#E2E6EA] rounded-lg p-6 sm:p-10 space-y-6">
        <div className="pb-4 border-b border-[#E2E6EA]">
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#0F4C5C]">
            Meridian Desk · Intelligence Product
          </p>
          <h2 className="mt-1 font-display text-2xl font-bold text-slate-900">
            {reportData.title}
          </h2>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            Prepared {new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC
          </p>
        </div>

        <div className="space-y-5">
          {reportData.sections.map((sec, idx) => (
            <section key={idx} className="space-y-1.5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                {sec.heading}
              </h3>
              <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                {sec.body}
              </p>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
