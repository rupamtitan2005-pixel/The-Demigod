import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Compass,
  Download,
  FileDown,
  Loader2,
  Mail,
  MessageSquare,
  Newspaper,
  Printer,
  Radar,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { NavSection, WorkspaceState } from '../types/intel';
import { formatIstDateTime, nowIstDate } from '../utils/time';
import {
  generateDailyIntelDispatchAi,
  type DailyIntelDispatch,
  type IntelBasisType,
  type IntelCategoryType,
  type IntelStreamType,
} from '../utils/ai';
import { downloadTextFile } from '../utils/storage';
import { downloadReportPdf, type PdfReportSection } from '../utils/pdf';
import { EditorialBlueprintGraphic, SectionMasthead } from './ExecutiveGraphics';
import { EditorialPhotoBanner } from './EditorialPhotoBanner';
import { AiDraftNotice } from './AiDraftNotice';
import { INTEL_DOMAIN_DECK, getNewsTopicImage } from '../utils/editorialMedia';

const STORAGE_KEY = 'meridian_intels_dispatches_v1';

interface IntelsHubViewProps {
  state: WorkspaceState;
  onNavigate?: (section: NavSection) => void;
  onOpenAnalysisEngine?: () => void;
  onFeedDispatchToInvestigation?: (dispatch: DailyIntelDispatch) => void;
  onNotify: (msg: string) => void;
}

interface AlertStatusData {
  ownerEmail: string;
  ownerPhoneMasked: string | null;
  emailConfigured: boolean;
  emailProvider: 'resend' | 'sendgrid' | null;
  smsConfigured: boolean;
  smsProvider: 'twilio' | null;
  scheduleLabel: string;
  schedulerActive: boolean;
  lastSentDate: string | null;
  lastDelivery: {
    date: string;
    sentAt: string;
    emailStatus: 'sent' | 'skipped' | 'failed';
    emailDetail: string;
    smsStatus: 'sent' | 'skipped' | 'failed';
    smsDetail: string;
    automated: boolean;
  } | null;
  missingSecrets: string[];
  hostingNote: string;
}

function getTodayIsoDate(): string {
  return nowIstDate();
}

function loadSavedDispatches(): DailyIntelDispatch[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DailyIntelDispatch[]) : [];
  } catch {
    return [];
  }
}

function saveDispatches(list: DailyIntelDispatch[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}

const THREAT_STYLES: Record<DailyIntelDispatch['threatLevel'], string> = {
  Low: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Guarded: 'bg-sky-50 text-sky-800 border-sky-200',
  Elevated: 'bg-amber-50 text-amber-800 border-amber-200',
  High: 'bg-orange-50 text-orange-900 border-orange-300',
  Critical: 'bg-red-50 text-red-800 border-red-300',
};

const STREAM_META: Record<
  IntelStreamType,
  { label: string; icon: typeof Newspaper; section: NavSection; accent: string }
> = {
  NEWS: {
    label: 'Open-Source News',
    icon: Newspaper,
    section: 'news',
    accent: 'text-sky-700 bg-sky-50 border-sky-200',
  },
  ALERTS: {
    label: 'Early Warning Alerts',
    icon: AlertTriangle,
    section: 'warnings',
    accent: 'text-amber-700 bg-amber-50 border-amber-200',
  },
  OSINT: {
    label: 'OSINT Research',
    icon: Radar,
    section: 'osint',
    accent: 'text-teal-700 bg-teal-50 border-teal-200',
  },
  GEOINT: {
    label: 'GEOINT & Atlas',
    icon: Compass,
    section: 'maps',
    accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
  },
  HUMINT: {
    label: 'HUMINT Sources',
    icon: Users,
    section: 'osint',
    accent: 'text-slate-700 bg-slate-100 border-slate-300',
  },
};

export function IntelsHubView({
  state,
  onNavigate,
  onOpenAnalysisEngine,
  onFeedDispatchToInvestigation,
  onNotify,
}: IntelsHubViewProps) {
  const [dispatches, setDispatches] = useState<DailyIntelDispatch[]>(() => loadSavedDispatches());
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const saved = loadSavedDispatches();
    return saved[0]?.date || getTodayIsoDate();
  });
  const [running, setRunning] = useState(false);
  const [autoAttemptedToday, setAutoAttemptedToday] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<IntelCategoryType | 'All'>('All');
  const [basisFilter, setBasisFilter] = useState<IntelBasisType | 'All'>('All');
  const [autoEnabled, setAutoEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('meridian_intels_autofusion') !== 'false';
  });
  const [alertStatus, setAlertStatus] = useState<AlertStatusData | null>(null);
  const [sendingAlert, setSendingAlert] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  const loadAlertStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts/status');
      if (!res.ok) return;
      const data = (await res.json()) as AlertStatusData;
      setAlertStatus(data);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadAlertStatus();
  }, [loadAlertStatus]);

  const today = getTodayIsoDate();

  const sourcePayload = useMemo(
    () => ({
      news: state.newsDispatches.slice(0, 12).map((d) => ({
        title: d.query || d.focus || 'News Dispatch',
        source: d.region || 'OSINT Feed',
      })),
      alerts: state.alerts
        .filter((a) => !a.acknowledged)
        .slice(0, 15)
        .map((a) => ({
          domain: a.category || a.indicator,
          title: a.title,
          severity: a.severity,
        })),
      osint: [
        ...(state.investigations ?? []).slice(0, 6).map((inv) => ({
          title: `[Engine] ${inv.title}`,
          summary: `${inv.intelligenceQuestion} (Confidence: ${inv.judgmentConfidence} ${inv.judgmentProbabilityPct}%, Gaps: ${inv.gaps.length})`,
        })),
        ...state.researchItems.slice(0, 12).map((r) => ({
          title: r.title,
          summary: r.facts.slice(0, 220),
        })),
      ],
      geoint: state.pins.slice(0, 15).map((p) => ({
        title: p.title,
        category: p.category,
        lat: p.lat,
        lng: p.lng,
      })),
      humint: state.humintSources.slice(0, 12).map((h) => ({
        alias: h.codename,
        reliability: h.reliability,
        credibility: h.credibility,
        summary: h.debriefSummary.slice(0, 220),
      })),
      countries: state.countries.slice(0, 12).map((c) => ({
        name: c.name,
        isoCode: c.isoCode,
        region: c.region,
      })),
    }),
    [
      state.newsDispatches,
      state.alerts,
      state.investigations,
      state.researchItems,
      state.pins,
      state.humintSources,
      state.countries,
    ]
  );

  const runFusion = useCallback(
    async (opts?: { automated?: boolean; silent?: boolean }) => {
      if (running) return;
      setRunning(true);
      setError(null);
      try {
        const dispatch = await generateDailyIntelDispatchAi({
          date: today,
          automated: Boolean(opts?.automated),
          ...sourcePayload,
        });
        setDispatches((prev) => {
          const filtered = prev.filter((d) => d.date !== dispatch.date);
          const next = [dispatch, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
          saveDispatches(next);
          return next;
        });
        setSelectedDate(dispatch.date);
        if (!opts?.silent) {
          onNotify(
            opts?.automated
              ? `Automated daily Intels dispatch compiled for ${dispatch.date}.`
              : `Daily Intels dispatch fused for ${dispatch.date}.`
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not run daily intelligence auto-fusion.';
        setError(msg);
        if (!opts?.silent) {
          onNotify(`Intels fusion notice: ${msg}`);
        }
      } finally {
        setRunning(false);
      }
    },
    [running, today, sourcePayload, onNotify]
  );

  // Automatically fuse today's dispatch once per calendar day when enabled
  useEffect(() => {
    if (!autoEnabled || autoAttemptedToday) return;
    const hasToday = dispatches.some((d) => d.date === today);
    if (!hasToday) {
      setAutoAttemptedToday(true);
      void runFusion({ automated: true, silent: true });
    } else {
      setAutoAttemptedToday(true);
    }
  }, [autoEnabled, autoAttemptedToday, dispatches, today, runFusion]);

  const activeDispatch =
    dispatches.find((d) => d.date === selectedDate) ?? dispatches[0] ?? null;

  const handleToggleAuto = (checked: boolean) => {
    setAutoEnabled(checked);
    try {
      window.localStorage.setItem('meridian_intels_autofusion', checked ? 'true' : 'false');
    } catch {
      // Ignore
    }
  };

  const handleSendAlertNow = async () => {
    if (sendingAlert) return;
    setSendingAlert(true);
    setAlertFeedback(null);
    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: activeDispatch?.date || today,
          dispatch: activeDispatch || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        status?: AlertStatusData;
        delivery?: {
          emailStatus: string;
          emailDetail: string;
          smsStatus: string;
          smsDetail: string;
        };
      };
      if (data.status) setAlertStatus(data.status);
      if (!res.ok) {
        setAlertFeedback({
          tone: 'warn',
          text: data.error || 'Could not dispatch alert right now.',
        });
        return;
      }
      const d = data.delivery;
      const sentAny = d?.emailStatus === 'sent' || d?.smsStatus === 'sent';
      const summary = d
        ? `Email: ${d.emailStatus} (${d.emailDetail}) · SMS: ${d.smsStatus} (${d.smsDetail})`
        : 'Alert check finished.';
      setAlertFeedback({ tone: sentAny ? 'ok' : 'warn', text: summary });
      onNotify(sentAny ? 'Daily Intel alert delivered.' : 'Alert ready — add provider secret to deliver.');
    } catch (err) {
      setAlertFeedback({
        tone: 'warn',
        text: err instanceof Error ? err.message : 'Alert request failed.',
      });
    } finally {
      setSendingAlert(false);
    }
  };

  const handleDeleteDispatch = (date: string) => {
    setDispatches((prev) => {
      const next = prev.filter((d) => d.date !== date);
      saveDispatches(next);
      setSelectedDate(next[0]?.date || today);
      return next;
    });
    onNotify(`Removed Intels dispatch for ${date}.`);
  };

  const handleExportMarkdown = () => {
    if (!activeDispatch) return;
    const lines = [
      `# Meridian Desk — Daily Intels Dispatch (${activeDispatch.date})`,
      '',
      `**Headline:** ${activeDispatch.headline}`,
      `**Threat Level:** ${activeDispatch.threatLevel}`,
      `**Generated:** ${activeDispatch.generatedAt}`,
      '',
      '## Executive Summary',
      activeDispatch.executiveSummary,
      '',
      '## Multi-Source Stream Digests',
      ...activeDispatch.streamDigests.flatMap((s) => [
        `### ${s.stream} — ${s.status}`,
        s.summary,
        ...s.keyItems.map((k) => `- ${k}`),
        '',
      ]),
      '## Priority Watchpoints',
      ...activeDispatch.priorityWatchpoints.map((w) => `- ${w}`),
      '',
      '## Recommended Collection Tasks',
      ...activeDispatch.recommendedActions.map((a) => `- ${a}`),
      '',
      `> ${activeDispatch.confidenceNote}`,
    ];
    downloadTextFile(
      `meridian-intels-${activeDispatch.date}.md`,
      lines.join('\n'),
      'text/markdown;charset=utf-8'
    );
    onNotify(`Exported Intels dispatch ${activeDispatch.date} as Markdown.`);
  };

  const handleExportJson = () => {
    if (!activeDispatch) return;
    downloadTextFile(
      `meridian-intels-${activeDispatch.date}.json`,
      JSON.stringify(activeDispatch, null, 2),
      'application/json;charset=utf-8'
    );
    onNotify(`Exported Intels dispatch ${activeDispatch.date} as JSON.`);
  };

  const handleExportPdf = () => {
    if (!activeDispatch) return;
    const sections: PdfReportSection[] = [
      {
        heading: 'Dispatch Metadata',
        body: [
          `Date: ${activeDispatch.date}`,
          `Threat Level: ${activeDispatch.threatLevel}`,
          `Generated: ${formatIstDateTime(activeDispatch.generatedAt)}`,
          activeDispatch.liveFeedsUsed?.length
            ? `Live Databases Pulled: ${activeDispatch.liveFeedsUsed.join(', ')}`
            : '',
          `Confidence Note: ${activeDispatch.confidenceNote}`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
      {
        heading: 'Executive Summary',
        body: activeDispatch.executiveSummary,
      },
    ];

    if (activeDispatch.categorizedItems?.length) {
      sections.push({
        heading: 'Categorized Global Intelligence Items',
        body: activeDispatch.categorizedItems
          .map(
            (item) =>
              `[${item.category} | ${item.severity} | ${item.basis}] ${item.title}\n${item.summary}\nSource: ${item.source}`
          )
          .join('\n\n'),
      });
    }

    if (activeDispatch.streamDigests.length > 0) {
      sections.push({
        heading: 'Multi-Source Stream Digests',
        body: activeDispatch.streamDigests
          .map((s) =>
            [
              `${s.stream} — ${s.status}`,
              s.summary,
              ...s.keyItems.map((k) => `- ${k}`),
            ].join('\n')
          )
          .join('\n\n'),
      });
    }

    if (activeDispatch.priorityWatchpoints.length > 0) {
      sections.push({
        heading: 'Priority Watchpoints',
        body: activeDispatch.priorityWatchpoints.map((w) => `- ${w}`).join('\n'),
      });
    }

    if (activeDispatch.recommendedActions.length > 0) {
      sections.push({
        heading: 'Recommended Collection Tasks',
        body: activeDispatch.recommendedActions.map((a) => `- ${a}`).join('\n'),
      });
    }

    downloadReportPdf(
      `meridian-intels-${activeDispatch.date}.pdf`,
      activeDispatch.headline,
      sections,
      `Meridian Desk · Daily Intels Dispatch (${activeDispatch.date})`
    );
    onNotify(`Downloaded Intels dispatch ${activeDispatch.date} as PDF.`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Executive Fusion Masthead */}
      <SectionMasthead
        kicker="Operations · All-Source Daily Fusion · Public Feed Synthesis"
        title="Intels Fusion Hub"
        description="Automated daily dispatches fusing public World News RSS, Economy & Trade wires, CISA KEV advisories, breach bulletins, and USGS seismic data alongside desk OSINT, GEOINT, Alerts, and HUMINT. Private dark-web marketplaces are not directly accessed."
        actions={
          <>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-200 border border-white/15 rounded-lg px-3 py-2 bg-white/[0.06] cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => handleToggleAuto(e.target.checked)}
              />
              Daily auto-report
            </label>
            <button
              type="button"
              disabled={running}
              onClick={() => void runFusion({ automated: false })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {running ? 'Fusing All Sources...' : 'Run Daily Intel Auto-Fusion'}
            </button>
          </>
        }
        graphic={
          <EditorialBlueprintGraphic
            label="Connected Public Feeds"
            blocks={[
              { code: 'RSS', title: 'World & Trade', active: true },
              { code: 'CISA', title: 'KEV Advisories', active: true },
              { code: 'USGS', title: 'Seismic Feed', active: true },
              { code: 'GEO', title: 'Atlas Pins', active: true },
              { code: 'HUM', title: 'HUMINT Matrix' },
              { code: 'ALT', title: 'Desk Warnings' },
            ]}
          />
        }
        metrics={[
          { label: 'Saved Dispatches', value: dispatches.length, detail: 'Daily fusion archive' },
          { label: 'Desk Warnings', value: state.alerts.length, detail: 'Linked indicator alerts', tone: 'amber' },
          { label: 'Countries Tracked', value: state.countries.length, detail: 'Active profiles', tone: 'teal' },
          { label: 'HUMINT Logged', value: state.humintSources.length, detail: 'Admiralty-graded sources' },
        ]}
      />

      {/* Visual Source Domain Strip */}
      <section aria-label="Intelligence Source Domains" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {INTEL_DOMAIN_DECK.map((domain) => (
          <div
            key={domain.category}
            className="group rounded-xl overflow-hidden border border-[#E2E6EA] bg-white"
          >
            <EditorialPhotoBanner
              photo={domain}
              eyebrow={domain.category}
              subtitle={domain.caption}
              heightClass="h-28 sm:h-32"
              compact
              showCredit={false}
              aiContext={{
                kind: 'intel',
                title: domain.category,
                region: domain.regionHint || 'Global',
                summary: domain.caption,
                subjectKey: `intel-domain:${domain.category}`,
              }}
            />
          </div>
        ))}
      </section>

      {/* Automated Daily Email & SMS Alerts */}
      <div className="bg-white border border-[#E2E6EA] rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="h-4 w-4 text-[#0F4C5C]" />
              <h2 className="text-sm font-semibold text-slate-900">
                Automated Daily Email &amp; SMS Alerts
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {alertStatus?.scheduleLabel || 'Daily at 12:30 IST'}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Recipient:{' '}
              <span className="font-mono text-slate-800">
                {alertStatus?.ownerEmail || 'rupamtitan2005@gmail.com'}
              </span>
              {alertStatus?.ownerPhoneMasked ? (
                <>
                  {' '}
                  · SMS:{' '}
                  <span className="font-mono text-slate-800">{alertStatus.ownerPhoneMasked}</span>
                </>
              ) : null}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border ${
                alertStatus?.emailConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <Mail className="h-3 w-3" />
              Email:{' '}
              {alertStatus?.emailConfigured
                ? `Ready (${alertStatus.emailProvider})`
                : 'Needs secret'}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border ${
                alertStatus?.smsConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              SMS: {alertStatus?.smsConfigured ? 'Ready (Twilio)' : 'Needs secret'}
            </span>
            <button
              type="button"
              disabled={sendingAlert}
              onClick={() => void handleSendAlertNow()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
            >
              {sendingAlert ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {sendingAlert ? 'Sending...' : 'Send Alert Now'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100 pt-2.5">
          <span>
            {alertStatus?.lastDelivery
              ? `Last run ${formatIstDateTime(alertStatus.lastDelivery.sentAt)} · Email: ${alertStatus.lastDelivery.emailStatus} · SMS: ${alertStatus.lastDelivery.smsStatus}`
              : 'Configure RESEND_API_KEY (or SENDGRID_API_KEY) and/or Twilio keys in Settings > Secrets to activate live delivery.'}
          </span>
          <span className="font-mono text-[10px] text-slate-400">
            Cron webhook: POST /api/alerts/cron
          </span>
        </div>

        {alertFeedback && (
          <div
            className={`text-xs rounded-md px-3 py-2 border ${
              alertFeedback.tone === 'ok'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}
          >
            {alertFeedback.text}
          </div>
        )}
      </div>

      {/* Live Source Counts Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {(
          [
            { key: 'NEWS', label: 'News Dispatches', count: state.newsDispatches.length },
            {
              key: 'ALERTS',
              label: 'Active Alerts',
              count: state.alerts.filter((a) => !a.acknowledged).length,
            },
            { key: 'OSINT', label: 'OSINT Items', count: state.researchItems.length },
            { key: 'GEOINT', label: 'GEOINT Pins', count: state.pins.length },
            { key: 'HUMINT', label: 'HUMINT Sources', count: state.humintSources.length },
          ] as Array<{ key: IntelStreamType; label: string; count: number }>
        ).map((item) => {
          const meta = STREAM_META[item.key];
          const Icon = meta.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate?.(meta.section)}
              className="bg-white border border-[#E2E6EA] hover:border-[#0F4C5C]/40 rounded-lg p-3.5 text-left transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-slate-500">
                <span className="text-[11px] font-medium">{item.label}</span>
                <Icon className="h-3.5 w-3.5 text-[#0F4C5C]" />
              </div>
              <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {item.count}
              </p>
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900"
        >
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            disabled={running}
            onClick={() => void runFusion({ automated: false })}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-900 text-white font-medium hover:bg-amber-800"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {/* Main Content Split: Archive Rail + Active Dispatch */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Date Archive */}
        <div className="lg:col-span-3 bg-white border border-[#E2E6EA] rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-[#F8F9FA] border-b border-[#E2E6EA] flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-[#0F4C5C]" />
              Daily Dispatch Archive
            </h2>
            <span className="text-[11px] font-mono text-slate-500">{dispatches.length}</span>
          </div>
          {dispatches.length === 0 ? (
            <p className="p-4 text-xs text-slate-500 leading-relaxed">
              No daily intelligence reports archived yet. Click &ldquo;Run Daily Intel Auto-Fusion&rdquo; to compile today&apos;s report.
            </p>
          ) : (
            <div className="divide-y divide-[#E2E6EA] max-h-[520px] overflow-y-auto">
              {dispatches.map((d) => {
                const isSelected = activeDispatch?.date === d.date;
                return (
                  <div
                    key={d.date}
                    className={`p-3 flex items-start justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#0F4C5C]/8 border-l-2 border-l-[#0F4C5C]' : 'hover:bg-slate-50'
                    }`}
                    onClick={() => setSelectedDate(d.date)}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {d.date}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                            THREAT_STYLES[d.threatLevel]
                          }`}
                        >
                          {d.threatLevel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2">{d.headline}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDispatch(d.date);
                      }}
                      title="Delete dispatch"
                      aria-label={`Delete dispatch ${d.date}`}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active Dispatch Report */}
        <div className="lg:col-span-9 space-y-4">
          {!activeDispatch ? (
            <div className="bg-white border border-[#E2E6EA] rounded-xl p-10 text-center space-y-3">
              <div className="h-12 w-12 mx-auto rounded-full bg-[#0F4C5C]/10 flex items-center justify-center">
                <Radar className="h-6 w-6 text-[#0F4C5C]" />
              </div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {running ? 'Compiling Today’s All-Source Intel Report...' : 'Ready for Daily Auto-Fusion'}
              </h2>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Meridian Desk aggregates live open-source news feeds alongside your workspace
                Alerts, OSINT research notes, GEOINT atlas pins, and HUMINT debriefs.
              </p>
              <button
                type="button"
                disabled={running}
                onClick={() => void runFusion({ automated: false })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-semibold"
              >
                {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Generate Dispatch for {today}
              </button>
            </div>
          ) : (
            <>
              {/* Threat Level & Executive Summary Banner */}
              <div className="bg-white border border-[#E2E6EA] rounded-xl overflow-hidden">
                <EditorialPhotoBanner
                  photo={getNewsTopicImage(
                    `${activeDispatch.headline} ${activeDispatch.executiveSummary}`,
                    activeDispatch.date
                  )}
                  eyebrow={`Daily Fusion Dispatch · ${activeDispatch.date}`}
                  title={activeDispatch.headline}
                  subtitle={`Threat Level: ${activeDispatch.threatLevel}${activeDispatch.automated ? ' · Auto-compiled' : ''}`}
                  metaRight={formatIstDateTime(activeDispatch.generatedAt)}
                  heightClass="h-44 sm:h-52"
                  aiContext={{
                    kind: 'intel',
                    title: activeDispatch.headline,
                    region: 'Global Fusion',
                    summary: activeDispatch.executiveSummary.slice(0, 320),
                    subjectKey: `intel-dispatch:${activeDispatch.date}:${activeDispatch.headline}`,
                  }}
                  autoGenerateAi
                />
                <div className="p-5 space-y-3">
                  <AiDraftNotice
                    compact
                    isAiGeneratedFallback
                    generatedAtFallback={formatIstDateTime(activeDispatch.generatedAt)}
                  />
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-slate-500">
                        {activeDispatch.date}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                          THREAT_STYLES[activeDispatch.threatLevel]
                        }`}
                      >
                        Threat Level: {activeDispatch.threatLevel}
                      </span>
                      {activeDispatch.automated && (
                        <span className="text-[11px] font-mono text-[#0F4C5C]">
                          Auto-compiled
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      {activeDispatch.headline}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {onFeedDispatchToInvestigation && (
                      <button
                        type="button"
                        onClick={() => onFeedDispatchToInvestigation(activeDispatch)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-semibold text-[#0F4C5C]"
                      >
                        Feed Dispatch to Engine
                      </button>
                    )}
                    {onOpenAnalysisEngine && (
                      <button
                        type="button"
                        onClick={onOpenAnalysisEngine}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                      >
                        Open Analysis Engine
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportPdf}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-semibold text-[#0F4C5C]"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      MD
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print
                    </button>
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">
                  {activeDispatch.executiveSummary}
                </p>

                <p className="text-[11px] text-slate-500 border-t border-[#E2E6EA] pt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span>{activeDispatch.confidenceNote}</span>
                  <span className="font-mono">
                    {formatIstDateTime(activeDispatch.generatedAt)}
                  </span>
                </p>

                {activeDispatch.liveFeedsUsed && activeDispatch.liveFeedsUsed.length > 0 && (
                  <div className="pt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-slate-600 mr-1">Live databases pulled:</span>
                    {activeDispatch.liveFeedsUsed.map((feed) => (
                      <span
                        key={feed}
                        className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono text-[10px]"
                      >
                        {feed}
                      </span>
                    ))}
                  </div>
                )}
                </div>
              </div>

              {/* Categorized Global Intelligence Feed with Explicit Provenance Badges */}
              {activeDispatch.categorizedItems && activeDispatch.categorizedItems.length > 0 && (
                <div className="bg-white border border-[#E2E6EA] rounded-xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Categorized Daily Global Intelligence
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Filter by category or provenance to distinguish real live data from AI assumptions.
                      </p>
                    </div>
                    <select
                      value={basisFilter}
                      onChange={(e) => setBasisFilter(e.target.value as IntelBasisType | 'All')}
                      aria-label="Filter by provenance basis"
                      className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5 bg-[#F8FAFC] text-slate-700"
                    >
                      <option value="All">All Provenance</option>
                      <option value="Verified Live Data">Verified Live Data</option>
                      <option value="Desk Record">Desk Record</option>
                      <option value="Analytical Assumption">Analytical Assumption</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        'All',
                        'Geopolitics',
                        'Cyber & Dark-Web Exposure',
                        'Military & Security',
                        'Economy & Trade',
                        'Energy & Infrastructure',
                        'Humanitarian & Hazards',
                      ] as Array<IntelCategoryType | 'All'>
                    ).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                          categoryFilter === cat
                            ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                            : 'bg-[#F8FAFC] text-slate-600 border-[#E2E6EA] hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {activeDispatch.categorizedItems
                      .filter(
                        (item) =>
                          (categoryFilter === 'All' || item.category === categoryFilter) &&
                          (basisFilter === 'All' || item.basis === basisFilter)
                      )
                      .map((item, idx) => {
                        const basisTone =
                          item.basis === 'Verified Live Data'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : item.basis === 'Analytical Assumption'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-sky-50 text-sky-800 border-sky-200';
                        const sevTone =
                          item.severity === 'Critical'
                            ? 'text-red-700'
                            : item.severity === 'High'
                              ? 'text-orange-700'
                              : item.severity === 'Elevated'
                                ? 'text-amber-700'
                                : 'text-slate-500';
                        return (
                          <div
                            key={`${item.title}-${idx}`}
                            className="border border-[#E2E6EA] rounded-lg p-3.5 bg-[#FAFBFD] space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#0F4C5C]">
                                {item.category}
                              </span>
                              <span
                                className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${basisTone}`}
                              >
                                {item.basis}
                              </span>
                            </div>
                            <h4 className="text-xs font-bold text-slate-900 leading-snug">
                              {item.title}
                            </h4>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {item.summary}
                            </p>
                            <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 pt-1 border-t border-[#E2E6EA]">
                              <span className="truncate font-mono">{item.source}</span>
                              <span className={`font-semibold uppercase shrink-0 ${sevTone}`}>
                                {item.severity}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* 5 Stream Digest Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeDispatch.streamDigests.map((digest) => {
                  const meta = STREAM_META[digest.stream] ?? STREAM_META.OSINT;
                  const Icon = meta.icon;
                  const statusTone =
                    digest.status === 'Urgent'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : digest.status === 'Elevated'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                  return (
                    <div
                      key={digest.stream}
                      className="bg-white border border-[#E2E6EA] rounded-xl p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`p-1.5 rounded-md border ${meta.accent}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <div>
                            <h3 className="text-xs font-bold text-slate-900">{digest.stream}</h3>
                            <p className="text-[11px] text-slate-500">{meta.label}</p>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${statusTone}`}
                        >
                          {digest.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">{digest.summary}</p>
                      {digest.keyItems.length > 0 && (
                        <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                          {digest.keyItems.map((k, idx) => (
                            <li key={idx}>{k}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Priority Watchpoints & Collection Tasks */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E2E6EA] rounded-xl p-4 space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Priority Watchpoints
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                    {activeDispatch.priorityWatchpoints.map((wp, idx) => (
                      <li key={idx}>{wp}</li>
                    ))}
                  </ul>
                </div>
                <div className="bg-white border border-[#E2E6EA] rounded-xl p-4 space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Recommended Collection Tasks
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                    {activeDispatch.recommendedActions.map((act, idx) => (
                      <li key={idx}>{act}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
