import { useMemo, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  History,
  Languages,
  Loader2,
  PhoneCall,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  COUNTRY_PARAMETERS,
  type ReportReviewStatus,
  type ReportVersionRecord,
  type WorkspaceState,
} from '../types/intel';
import {
  buildWordDocumentHtml,
  pinsAndOverlaysToGeoJson,
  researchItemsToBibtex,
  rowsToCsv,
} from '../utils/research';
import { computeCountryRiskProfile } from '../utils/analytics';
import { buildPublicationHtml, type PublicationChartBar } from '../utils/intelEngines';
import { compileInvestigationBrief } from '../utils/analysisEngine';
import { nowIstLabel } from '../utils/time';
import {
  generateExecutiveBriefAi,
  TRANSLATION_LANGUAGES,
  translateTextAi,
  type ExecutiveBriefResponse,
} from '../utils/ai';
import { downloadReportPdf } from '../utils/pdf';
import { downloadTextFile } from '../utils/storage';
import { AiDraftNotice } from './AiDraftNotice';
import type { CommsHubContext } from './LiveCommsModal';
import { EditorialBlueprintGraphic, SectionMasthead } from './ExecutiveGraphics';

export type ReportType =
  | 'Intelligence Assessment (Analysis Engine)'
  | 'Executive Intelligence Brief'
  | 'Strategic Country Assessment'
  | 'Geopolitical Risk Report'
  | 'Country Comparison Report'
  | 'Situation Report (SITREP)'
  | 'Intelligence Estimate'
  | 'Economic assessment'
  | 'Infrastructure report'
  | 'Historical research report'
  | 'Map collection';

interface ReportStudioViewProps {
  state: WorkspaceState;
  initialReportType?: ReportType;
  initialInvestigationId?: string;
  onOpenComms: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
  onSaveVersion?: (version: Omit<ReportVersionRecord, 'id'>) => void;
  onUpdateVersionStatus?: (id: string, status: ReportReviewStatus, note?: string) => void;
  onDeleteVersion?: (id: string) => void;
  isOwner?: boolean;
  currentUserLabel?: string;
}

const REPORT_TYPES: ReportType[] = [
  'Intelligence Assessment (Analysis Engine)',
  'Executive Intelligence Brief',
  'Strategic Country Assessment',
  'Geopolitical Risk Report',
  'Country Comparison Report',
  'Situation Report (SITREP)',
  'Intelligence Estimate',
  'Economic assessment',
  'Infrastructure report',
  'Historical research report',
  'Map collection',
];

export function ReportStudioView({
  state,
  initialReportType,
  initialInvestigationId,
  onOpenComms,
  onNotify,
  onSaveVersion,
  onUpdateVersionStatus,
  onDeleteVersion,
  isOwner = false,
  currentUserLabel = 'Analyst',
}: ReportStudioViewProps) {
  const [reportType, setReportType] = useState<ReportType>(
    () =>
      initialReportType ??
      (initialInvestigationId
        ? 'Intelligence Assessment (Analysis Engine)'
        : 'Strategic Country Assessment')
  );
  const [countryId, setCountryId] = useState<string>(state.countries[0]?.id ?? '');
  const [investigationId, setInvestigationId] = useState<string>(
    () => initialInvestigationId ?? state.investigations?.[0]?.id ?? ''
  );
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [aiBriefByKey, setAiBriefByKey] = useState<Record<string, ExecutiveBriefResponse>>({});
  const [targetLanguage, setTargetLanguage] = useState<string>('Spanish');
  const [translating, setTranslating] = useState(false);
  const [showTranslated, setShowTranslated] = useState(false);
  const [translatedByKey, setTranslatedByKey] = useState<
    Record<
      string,
      { language: string; title: string; sections: Array<{ heading: string; body: string }> }
    >
  >({});

  const [reviewNote, setReviewNote] = useState('');
  const [restoredByKey, setRestoredByKey] = useState<
    Record<string, { title: string; sections: Array<{ heading: string; body: string }>; versionNumber: number }>
  >({});

  const investigations = state.investigations ?? [];
  const selectedInvestigation =
    investigations.find((inv) => inv.id === investigationId) ?? investigations[0] ?? null;

  const reportKey =
    reportType === 'Strategic Country Assessment'
      ? `${reportType}::${countryId}`
      : reportType === 'Intelligence Assessment (Analysis Engine)'
      ? `${reportType}::${selectedInvestigation?.id ?? 'none'}`
      : reportType;
  const activeBrief = aiBriefByKey[reportKey] ?? null;
  const activeTranslation = translatedByKey[reportKey] ?? null;
  const activeRestored = restoredByKey[reportKey] ?? null;

  const selectedCountry =
    state.countries.find((c) => c.id === countryId) ?? state.countries[0];

  const compiledInvestigation = useMemo(() => {
    if (reportType !== 'Intelligence Assessment (Analysis Engine)' || !selectedInvestigation) {
      return null;
    }
    const invCountry = state.countries.find(
      (c) => c.id === selectedInvestigation.countryId
    );
    return compileInvestigationBrief(selectedInvestigation, {
      country: invCountry,
      achMatrices: state.achMatrices ?? [],
      conclusions: state.conclusions ?? [],
      riskDependencies: state.riskDependencies,
      scenarios: state.scenarios,
      swotByCountry: state.swotByCountry,
      pestleByCountry: state.pestleByCountry,
      researchItems: state.researchItems,
      humintSources: state.humintSources,
    });
  }, [reportType, selectedInvestigation, state]);

  const versionsForReport = useMemo(
    () =>
      (state.reportVersions ?? [])
        .filter((v) => v.reportKey === reportKey)
        .sort((a, b) => b.versionNumber - a.versionNumber),
    [state.reportVersions, reportKey]
  );

  const latestVersion = versionsForReport[0] ?? null;

  const chartBars = useMemo<PublicationChartBar[]>(() => {
    if (reportType === 'Strategic Country Assessment' && selectedCountry) {
      const profile = computeCountryRiskProfile(selectedCountry, state.timelineEvents, state.riskDependencies);
      return profile.axes.map((ax) => ({
        label: ax.axis,
        value: ax.score,
        maxValue: 100,
        color: ax.score >= 65 ? '#B91C1C' : ax.score >= 45 ? '#D97706' : '#0F4C5C',
      }));
    }
    return state.countries.slice(0, 8).map((c) => {
      const profile = computeCountryRiskProfile(c, state.timelineEvents, state.riskDependencies);
      return {
        label: `${c.name} (${c.isoCode})`,
        value: profile.compositeScore,
        maxValue: 100,
        color: profile.compositeScore >= 65 ? '#B91C1C' : profile.compositeScore >= 45 ? '#D97706' : '#0F4C5C',
      };
    });
  }, [reportType, selectedCountry, state.countries, state.timelineEvents, state.riskDependencies]);

  const bibliography = useMemo(() => {
    if (compiledInvestigation) {
      return compiledInvestigation.bibliography;
    }
    const relevant =
      reportType === 'Strategic Country Assessment' && selectedCountry
        ? state.researchItems.filter((r) => r.countryId === selectedCountry.id || !r.countryId)
        : state.researchItems;
    return relevant.slice(0, 20).map(
      (r) =>
        `${r.citationAuthor} (${r.citationYear}). "${r.title}" [${r.evidenceClass}]. ${r.projectTag}${r.sourceUrl ? ` — ${r.sourceUrl}` : ''}`
    );
  }, [compiledInvestigation, reportType, selectedCountry, state.researchItems]);

  const reportData = useMemo(() => {
    if (activeRestored) {
      return { title: activeRestored.title, sections: activeRestored.sections };
    }
    if (compiledInvestigation) {
      const nextSections = [...compiledInvestigation.sections];
      if (activeBrief) {
        nextSections.unshift({
          heading: 'AI Executive Brief & 6–12 Month Forecast (Draft — Pending Human Review)',
          body: [
            'Key Judgments:',
            ...activeBrief.keyJudgments.map((j) => `• ${j}`),
            '',
            'Critical Assumptions:',
            ...activeBrief.criticalAssumptions.map((a) => `• ${a}`),
            '',
            `Short-Term Forecast: ${activeBrief.shortTermForecast}`,
            '',
            'Watchlist Priorities:',
            ...activeBrief.watchlistPriorities.map((w) => `• ${w}`),
          ].join('\n'),
        });
      }
      return {
        title: `${compiledInvestigation.title} — Intelligence Assessment`,
        sections: nextSections,
      };
    }
    const sections: Array<{ heading: string; body: string }> = [];
    let title: string = reportType;

    if (reportType === 'Strategic Country Assessment' && selectedCountry) {
      title = `${selectedCountry.name} — Strategic Country Assessment`;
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
    } else if (reportType === 'Country Comparison Report') {
      title = 'Global Country Comparison Report';
      for (const c of state.countries) {
        const profile = computeCountryRiskProfile(c, state.timelineEvents, state.riskDependencies);
        sections.push({
          heading: `${c.name} (${c.isoCode}) — ${c.region} · Risk ${profile.compositeScore}/100`,
          body: `Confidence: ${c.confidenceRating} · Uncertainty: ${profile.uncertaintyScore}/100\nOverview: ${c.overview}\nEnergy: ${c.parameters.energy.notes}\nTrade: ${c.parameters.trade.notes}\nStrategic Position: ${c.parameters.strategic.notes}`,
        });
      }
    } else if (reportType === 'Situation Report (SITREP)') {
      title = 'Operational Situation Report (SITREP)';
      const openWarnings = state.alerts.filter((a) => a.status !== 'Resolved');
      sections.push({
        heading: 'Operational Posture',
        body: `Active cases: ${state.cases.filter((c) => c.status !== 'Archived').length}\nOpen early warnings: ${openWarnings.length} (${openWarnings.filter((a) => a.severity === 'High' || a.status === 'Escalated').length} High/Escalated)\nTracked countries: ${state.countries.length}\nMapped sites: ${state.pins.length}\nKnowledge Graph records: ${state.entities.length} entities / ${state.links.length} relationships`,
      });
      if (openWarnings.length > 0) {
        sections.push({
          heading: 'Active Early Warning Signals',
          body: openWarnings
            .slice(0, 12)
            .map((a) => `[${a.severity}${a.sourceReliability ? ` · ${a.sourceReliability}` : ''}] ${a.title} (${a.date}) — ${a.changeNote}`)
            .join('\n'),
        });
      }
      const recentEvents = [...state.timelineEvents].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
      if (recentEvents.length > 0) {
        sections.push({
          heading: 'Recent Timeline Developments',
          body: recentEvents.map((ev) => `${ev.date} [${ev.category}] ${ev.title}: ${ev.description}`).join('\n'),
        });
      }
    } else if (reportType === 'Intelligence Estimate') {
      title = 'Strategic Intelligence Estimate (6–24 Months)';
      sections.push({
        heading: 'Estimate Scope & Method',
        body: 'Synthesizes structured country dossiers, ACH Bayesian hypothesis weighting, calibrated evidence-to-conclusion trails, scenario projections, open early warning signals, and forecast backtesting metrics.',
      });
      if ((state.achMatrices ?? []).length > 0) {
        sections.push({
          heading: 'Competing Hypotheses (ACH) Matrix Summary',
          body: (state.achMatrices ?? [])
            .map((m) => `• ${m.title}: ${m.question} (${m.hypotheses.length} hypotheses, ${m.evidenceRows.length} evidence rows)`)
            .join('\n'),
        });
      }
      if ((state.conclusions ?? []).length > 0) {
        sections.push({
          heading: 'Evidence-to-Conclusion Judgments & Calibration',
          body: (state.conclusions ?? [])
            .map(
              (c) =>
                `• ${c.title} [${c.confidence} confidence · ${c.probabilityPct}%] — Supporting: ${c.supportingEvidence.length} | Contradictory: ${c.contradictoryEvidence.length} | Red-Team Challenges: ${c.redTeamReviews.length}\n  ${c.conclusion}`
            )
            .join('\n'),
        });
      }
      for (const sc of state.scenarios) {
        const cname = state.countries.find((c) => c.id === sc.countryId)?.name ?? 'Global';
        sections.push({
          heading: `${sc.title} (${cname} · ${sc.horizon} · ${sc.confidence} confidence)`,
          body: `Key Assumptions:\n${sc.assumptions.map((a) => `• ${a}`).join('\n')}\n\nProjected Outcomes:\n${sc.projectedOutcomes.map((o) => `• ${o}`).join('\n')}\n\nWatch Indicators:\n${sc.watchIndicators.map((w) => `• ${w}`).join('\n')}`,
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
    } else if (reportType === 'Geopolitical Risk Report') {
      title = 'Geopolitical Risk & Dependency Report';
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
        heading: 'Executive Snapshot',
        body: `Countries tracked: ${state.countries.length}\nActive cases: ${state.cases.filter((c) => c.status !== 'Archived').length}\nResearch library records: ${state.researchItems.length}\nMap pins: ${state.pins.length}\nHUMINT sources: ${state.humintSources.length}\nTimeline events: ${state.timelineEvents.length}\nOpen warnings: ${state.alerts.filter((a) => a.status !== 'Resolved').length}`,
      });
      for (const c of state.countries) {
        sections.push({
          heading: `${c.name} (${c.region})`,
          body: `${c.parameters.strategic.notes}\nAnalyst Assessment: ${c.analystAssessment}`,
        });
      }
    }

    if (activeBrief) {
      sections.unshift({
        heading: 'AI Executive Brief & 6–12 Month Forecast',
        body: [
          'Key Judgments:',
          ...activeBrief.keyJudgments.map((j) => `• ${j}`),
          '',
          'Critical Assumptions:',
          ...activeBrief.criticalAssumptions.map((a) => `• ${a}`),
          '',
          `Short-Term Forecast: ${activeBrief.shortTermForecast}`,
          '',
          'Watchlist Priorities:',
          ...activeBrief.watchlistPriorities.map((w) => `• ${w}`),
        ].join('\n'),
      });
    }

    return { title, sections };
  }, [reportType, selectedCountry, state, activeBrief, activeRestored, compiledInvestigation]);

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    setBriefError(null);
    const sectionsText = reportData.sections
      .filter((s) => s.heading !== 'AI Executive Brief & 6–12 Month Forecast')
      .map((s) => `${s.heading}\n${s.body}`)
      .join('\n\n');
    try {
      const brief = await generateExecutiveBriefAi(reportData.title, sectionsText);
      setAiBriefByKey((prev) => ({ ...prev, [reportKey]: brief }));
      onNotify('Added AI Executive Brief & Forecast to this report and exports.');
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate executive brief.');
    } finally {
      setBriefLoading(false);
    }
  };

  const displayReport =
    showTranslated && activeTranslation ? activeTranslation : reportData;

  const handleTranslateReport = async () => {
    setTranslating(true);
    setBriefError(null);
    try {
      const marker = '[[[SEC]]]';
      const serialized = [
        `TITLE: ${reportData.title}`,
        ...reportData.sections.map((s) => `${marker}\n${s.heading}\n---\n${s.body}`),
      ].join('\n');
      const clipped = serialized.slice(0, 15000);
      const res = await translateTextAi({
        text: clipped,
        targetLanguage,
      });
      const parts = res.translatedText.split(marker);
      const translatedTitle = (parts[0] || '')
        .replace(/^TITLE:\s*/i, '')
        .trim() || `${reportData.title} (${targetLanguage})`;
      const translatedSections = parts.slice(1).map((block, idx) => {
        const cleaned = block.trim();
        const sepIdx = cleaned.indexOf('---');
        if (sepIdx !== -1) {
          return {
            heading: cleaned.slice(0, sepIdx).trim() || reportData.sections[idx]?.heading || `Section ${idx + 1}`,
            body: cleaned.slice(sepIdx + 3).trim(),
          };
        }
        return {
          heading: reportData.sections[idx]?.heading || `Section ${idx + 1}`,
          body: cleaned,
        };
      });

      setTranslatedByKey((prev) => ({
        ...prev,
        [reportKey]: {
          language: targetLanguage,
          title: translatedTitle,
          sections:
            translatedSections.length > 0
              ? translatedSections
              : [{ heading: targetLanguage, body: res.translatedText }],
        },
      }));
      setShowTranslated(true);
      onNotify(`Translated report into ${targetLanguage} (preview & exports updated).`);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to translate report.');
    } finally {
      setTranslating(false);
    }
  };

  const slug = displayReport.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'meridian-report';

  const exportMarkdown = () => {
    const md = [
      `# ${displayReport.title}`,
      `Generated by Meridian Desk · ${nowIstLabel()}`,
      '',
      ...displayReport.sections.flatMap((s) => [`## ${s.heading}`, '', s.body, '']),
    ].join('\n');
    downloadTextFile(`${slug}.md`, md, 'text/markdown;charset=utf-8');
    onNotify('Exported Markdown report (.md).');
  };

  const exportWord = () => {
    const sectionsWithAnnex =
      bibliography.length > 0
        ? [
            ...displayReport.sections,
            { heading: 'Source Bibliography & Evidence Annex', body: bibliography.map((b, i) => `${i + 1}. ${b}`).join('\n') },
          ]
        : displayReport.sections;
    const html = buildWordDocumentHtml(displayReport.title, sectionsWithAnnex);
    downloadTextFile(`${slug}.doc`, html, 'application/msword;charset=utf-8');
    onNotify('Exported Word-compatible document (.doc) with Evidence Annex.');
  };

  const exportHtml = () => {
    const subtitle = `Prepared ${nowIstLabel()} · Template: ${reportType}`;
    const html = buildPublicationHtml(displayReport.title, subtitle, displayReport.sections, {
      chartBars,
      bibliography,
      statusLabel: latestVersion?.status ?? 'Draft',
      reviewerLabel: latestVersion?.reviewedBy,
    });
    downloadTextFile(`${slug}.html`, html, 'text/html;charset=utf-8');
    onNotify('Exported interactive HTML publication (.html) with embedded SVG chart & bibliography.');
  };

  const exportCsv = () => {
    const csv = rowsToCsv(
      ['Section', 'Content'],
      displayReport.sections.map((s) => [s.heading, s.body.replace(/\n/g, ' ')])
    );
    downloadTextFile(`${slug}.csv`, csv, 'text/csv;charset=utf-8');
    onNotify('Exported spreadsheet (.csv).');
  };

  const exportJson = () => {
    const payload =
      reportType === 'Map collection'
        ? pinsAndOverlaysToGeoJson(state.pins, state.overlays, displayReport.title)
        : { ...displayReport, bibliography, chartBars, status: latestVersion?.status ?? 'Draft' };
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

  const exportPdf = () => {
    try {
      const sectionsWithAnnex =
        bibliography.length > 0
          ? [
              ...displayReport.sections,
              { heading: 'Source Bibliography & Evidence Annex', body: bibliography.map((b, i) => `${i + 1}. ${b}`).join('\n') },
            ]
          : displayReport.sections;
      downloadReportPdf(`${slug}.pdf`, displayReport.title, sectionsWithAnnex);
      onNotify(`Downloaded PDF report (${slug}.pdf).`);
    } catch {
      onNotify('Could not generate PDF file. Try HTML (.html), Word (.doc), or Markdown (.md).');
    }
  };

  const handleSaveSnapshot = (initialStatus: ReportReviewStatus) => {
    if (!onSaveVersion) return;
    const nextNum = (versionsForReport[0]?.versionNumber ?? 0) + 1;
    onSaveVersion({
      reportKey,
      versionNumber: nextNum,
      title: displayReport.title,
      templateType: reportType,
      status: initialStatus,
      savedAt: nowIstLabel(),
      savedBy: currentUserLabel,
      reviewNote: reviewNote.trim() || undefined,
      sections: displayReport.sections,
    });
    setReviewNote('');
    onNotify(`Saved v${nextNum} (${initialStatus}) to version history.`);
  };

  const handlePrint = () => {
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();
    if (inIframe) {
      onNotify('Preview blocks browser print dialogs — use Download PDF for instant saving, or open the app in its own tab to print.');
    }
    try {
      window.print();
    } catch {
      onNotify('Browser print dialog blocked. Use Download PDF instead.');
    }
  };

  const savedVersionsCount = state.reportVersions?.length ?? 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="no-print">
        <SectionMasthead
          kicker="Module 10 · Institutional Briefing & Multi-Format Export"
          title="Intelligence Report Studio"
          description="Compile publication-grade dossiers from live country profiles, geospatial collections, risk matrices, and verified research archives."
          graphic={
            <EditorialBlueprintGraphic
              label="Publication Pipeline"
              blocks={[
                { code: 'PDF', title: 'Print Layout', active: true },
                { code: 'DOC', title: 'Word Briefing', active: true },
                { code: 'MD', title: 'Markdown Desk' },
                { code: 'CSV', title: 'Data Tables' },
                { code: 'JSON', title: 'GeoJSON Pack' },
                { code: 'BIB', title: 'Zotero BibTeX' },
              ]}
            />
          }
          metrics={[
            {
              label: 'Active Report',
              value:
                reportType === 'Intelligence Assessment (Analysis Engine)'
                  ? 'Engine Brief'
                  : reportType.split(' ')[0],
              detail: reportType,
            },
            { label: 'Country Dossiers', value: state.countries.length, detail: 'Available sources' },
            { label: 'Saved Versions', value: savedVersionsCount, detail: 'Revision archive', tone: 'teal' },
            { label: 'Evidence Records', value: state.researchItems.length, detail: `${state.pins.length} map pins linked` },
          ]}
        />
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

          {reportType === 'Strategic Country Assessment' && (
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

          {reportType === 'Intelligence Assessment (Analysis Engine)' && (
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Target Investigation</span>
              <select
                value={selectedInvestigation?.id ?? ''}
                onChange={(e) => setInvestigationId(e.target.value)}
                className="w-full text-sm bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
              >
                {investigations.length === 0 ? (
                  <option value="">No investigations saved yet</option>
                ) : (
                  investigations.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.title} ({inv.judgmentConfidence})
                    </option>
                  ))
                )}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E6EA]">
          <button
            type="button"
            disabled={briefLoading}
            onClick={handleGenerateBrief}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            {briefLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-[#6FD0DF]" />
            )}
            {briefLoading ? 'Synthesizing...' : activeBrief ? 'Refresh AI Brief' : 'Generate AI Executive Brief'}
          </button>
          <button
            type="button"
            onClick={exportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            PDF (.pdf)
          </button>
          <button
            type="button"
            onClick={exportHtml}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-xs font-medium text-[#0F4C5C] whitespace-nowrap shrink-0"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            HTML (.html)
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
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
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
          <button
            type="button"
            onClick={() =>
              onOpenComms({
                roomLabel: `report-${slug.slice(0, 20)}`,
                initialTab: 'video',
                initialText: `${displayReport.title}\n\n${displayReport.sections
                  .slice(0, 2)
                  .map((s) => `${s.heading}: ${s.body}`)
                  .join('\n\n')}`,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] text-xs font-medium whitespace-nowrap shrink-0"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Briefing Call
          </button>
          <div className="inline-flex items-center gap-1.5 border border-[#E2E6EA] rounded-lg px-2 py-1 bg-[#F8F9FA]">
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              aria-label="Report translation language"
              className="text-xs bg-transparent text-slate-800 focus:outline-none"
            >
              {TRANSLATION_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.label}>
                  {lang.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={translating}
              onClick={handleTranslateReport}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-[11px] font-medium whitespace-nowrap"
            >
              {translating ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
              {translating ? 'Translating...' : 'Translate Report'}
            </button>
          </div>
          {activeTranslation && (
            <button
              type="button"
              onClick={() => setShowTranslated((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
            >
              {showTranslated ? 'Show Original' : `Show ${activeTranslation.language}`}
            </button>
          )}
        </div>

        {briefError && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {briefError}
          </div>
        )}
      </div>

      {/* Version History & Peer Review Workflow */}
      {onSaveVersion && (
        <section className="no-print bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#0F4C5C]" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Version History &amp; Review Workflow
              </h2>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                ({versionsForReport.length} saved)
              </span>
            </div>
            {activeRestored && (
              <button
                type="button"
                onClick={() =>
                  setRestoredByKey((prev) => {
                    const next = { ...prev };
                    delete next[reportKey];
                    return next;
                  })
                }
                className="text-xs font-medium text-[#0F4C5C] hover:underline"
              >
                Viewing v{activeRestored.versionNumber} · Return to live draft
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Revision or review note (optional)..."
              aria-label="Revision note"
              className="flex-1 min-w-[220px] text-xs border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <button
              type="button"
              onClick={() => handleSaveSnapshot('Draft')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              Save Draft Snapshot
            </button>
            <button
              type="button"
              onClick={() => handleSaveSnapshot('In Review')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium whitespace-nowrap"
            >
              Submit for Review
            </button>
            {isOwner && (
              <button
                type="button"
                onClick={() => handleSaveSnapshot('Approved')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Save &amp; Approve
              </button>
            )}
          </div>

          {versionsForReport.length > 0 && (
            <div className="divide-y divide-[#E2E6EA] border border-[#E2E6EA] rounded-md overflow-hidden">
              {versionsForReport.slice(0, 6).map((v) => {
                const statusTone =
                  v.status === 'Approved'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : v.status === 'In Review'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200';
                return (
                  <div
                    key={v.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white hover:bg-slate-50/60"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono font-semibold text-slate-900">v{v.versionNumber}</span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusTone}`}>
                        {v.status}
                      </span>
                      <span className="text-slate-700 truncate">{v.savedBy}</span>
                      <span className="font-mono text-[11px] text-slate-400">{v.savedAt}</span>
                      {v.reviewNote && (
                        <span className="text-slate-500 italic truncate max-w-[260px]">
                          &ldquo;{v.reviewNote}&rdquo;
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setRestoredByKey((prev) => ({
                            ...prev,
                            [reportKey]: {
                              title: v.title,
                              sections: v.sections,
                              versionNumber: v.versionNumber,
                            },
                          }));
                          onNotify(`Loaded snapshot v${v.versionNumber} into preview.`);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] text-[11px] text-slate-700 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                      {onUpdateVersionStatus && v.status !== 'In Review' && v.status !== 'Approved' && (
                        <button
                          type="button"
                          onClick={() => onUpdateVersionStatus(v.id, 'In Review')}
                          className="px-2 py-1 rounded border border-amber-300 bg-amber-50 text-[11px] text-amber-800 hover:bg-amber-100"
                        >
                          Request Review
                        </button>
                      )}
                      {onUpdateVersionStatus && isOwner && v.status !== 'Approved' && (
                        <button
                          type="button"
                          onClick={() => onUpdateVersionStatus(v.id, 'Approved', 'Approved by The Demigod')}
                          className="px-2 py-1 rounded border border-emerald-300 bg-emerald-50 text-[11px] text-emerald-800 hover:bg-emerald-100"
                        >
                          Approve
                        </button>
                      )}
                      {onDeleteVersion && (
                        <button
                          type="button"
                          onClick={() => onDeleteVersion(v.id)}
                          aria-label={`Delete version ${v.versionNumber}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Live Printable Report Preview */}
      <article className="print-report bg-white border border-[#E2E6EA] rounded-lg p-6 sm:p-10 space-y-6">
        <div className="pb-4 border-b border-[#E2E6EA] flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#0F4C5C]">
              Meridian Desk · {reportType}
              {showTranslated && activeTranslation ? ` · ${activeTranslation.language} Translation` : ''}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-slate-900">
              {displayReport.title}
            </h2>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              Prepared {nowIstLabel()}
            </p>
          </div>
          {latestVersion && (
            <span
              className={`px-2.5 py-1 rounded border text-[11px] font-semibold ${
                latestVersion.status === 'Approved'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : latestVersion.status === 'In Review'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              v{latestVersion.versionNumber} · {latestVersion.status}
            </span>
          )}
        </div>

        {(activeBrief || selectedInvestigation?.aiDraftMeta?.isAiDraft) && (
          <AiDraftNotice
            meta={selectedInvestigation?.aiDraftMeta}
            isAiGeneratedFallback={Boolean(activeBrief)}
          />
        )}

        {/* Embedded SVG Quantitative Chart */}
        {chartBars.length > 0 && (
          <div className="bg-[#F8FAFC] border border-[#E2E6EA] rounded-lg p-4 space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-wider text-slate-600">
              {reportType === 'Strategic Country Assessment' && selectedCountry
                ? `${selectedCountry.name} — 6-Axis Vulnerability Snapshot`
                : 'Tracked Countries — Composite Risk Comparison'}
            </p>
            <svg
              viewBox={`0 0 640 ${chartBars.length * 32 + 10}`}
              className="w-full h-auto"
              role="img"
              aria-label="Quantitative comparison chart"
            >
              {chartBars.map((b, i) => {
                const max = b.maxValue ?? 100;
                const width = Math.max(4, Math.min(350, Math.round((b.value / max) * 350)));
                const y = i * 32 + 6;
                return (
                  <g key={b.label}>
                    <text x="6" y={y + 15} fontSize="11" fill="#334155" fontFamily="sans-serif">
                      {b.label.slice(0, 28)}
                    </text>
                    <rect x="210" y={y + 3} width="350" height="16" rx="3" fill="#E2E8F0" />
                    <rect x="210" y={y + 3} width={width} height="16" rx="3" fill={b.color || '#0F4C5C'} />
                    <text x="572" y={y + 15} fontSize="11" fontWeight="700" fill="#0F172A" fontFamily="monospace">
                      {b.value}/{max}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}

        <div className="space-y-5">
          {displayReport.sections.map((sec, idx) => (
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

        {/* Auto-Generated Evidence Annex & Source Bibliography */}
        {bibliography.length > 0 && (
          <section className="pt-5 border-t border-[#E2E6EA] space-y-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Source Bibliography &amp; Evidence Annex ({bibliography.length})
            </h3>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 leading-relaxed">
              {bibliography.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          </section>
        )}
      </article>
    </div>
  );
}
