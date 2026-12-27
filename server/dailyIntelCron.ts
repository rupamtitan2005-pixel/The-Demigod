import fs from 'fs';
import path from 'path';
import { formatUtcHourAsIst, nowIstDate } from '../src/utils/time';

export interface AlertDispatchItem {
  category?: string;
  severity?: string;
  basis?: string;
  title?: string;
  summary?: string;
  source?: string;
}

export interface AlertDispatchPayload {
  date: string;
  headline: string;
  threatLevel: string;
  executiveSummary: string;
  generatedAt?: string;
  categorizedItems?: AlertDispatchItem[];
  priorityWatchpoints?: string[];
  recommendedActions?: string[];
  liveFeedsUsed?: string[];
  confidenceNote?: string;
}

export interface AlertProviderConfig {
  ownerEmail: string;
  ownerPhoneMasked: string | null;
  hasPhone: boolean;
  emailProvider: 'resend' | 'sendgrid' | null;
  smsProvider: 'twilio' | null;
  fromEmail: string;
  scheduleHourUtc: number;
  cronProtected: boolean;
}

export interface AlertDeliveryRecord {
  date: string;
  sentAt: string;
  emailStatus: 'sent' | 'skipped' | 'failed';
  emailDetail: string;
  smsStatus: 'sent' | 'skipped' | 'failed';
  smsDetail: string;
  automated: boolean;
}

export interface AlertStatusResponse {
  ownerEmail: string;
  ownerPhoneMasked: string | null;
  emailConfigured: boolean;
  emailProvider: 'resend' | 'sendgrid' | null;
  smsConfigured: boolean;
  smsProvider: 'twilio' | null;
  scheduleHourUtc: number;
  scheduleLabel: string;
  cronProtected: boolean;
  schedulerActive: boolean;
  lastSentDate: string | null;
  lastDelivery: AlertDeliveryRecord | null;
  nextScheduledCheck: string;
  missingSecrets: string[];
  hostingNote: string;
}

const DEFAULT_OWNER_EMAIL = 'rupamtitan2005@gmail.com';
const STATE_FILE = path.resolve(process.cwd(), '.meridian-daily-dispatch.json');

interface PersistedCronState {
  lastSentDate: string | null;
  lastDelivery: AlertDeliveryRecord | null;
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let initialTimer: ReturnType<typeof setTimeout> | null = null;
let schedulerRunning = false;

function readPersistedState(): PersistedCronState {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return { lastSentDate: null, lastDelivery: null };
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedCronState>;
    return {
      lastSentDate: typeof parsed.lastSentDate === 'string' ? parsed.lastSentDate : null,
      lastDelivery: parsed.lastDelivery ?? null,
    };
  } catch {
    return { lastSentDate: null, lastDelivery: null };
  }
}

function writePersistedState(state: PersistedCronState): void {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only filesystems
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskPhone(phone: string): string {
  const trimmed = phone.trim();
  if (trimmed.length <= 4) return '****';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value || '').trim();
  if (!trimmed || trimmed.startsWith('MY_')) return '';
  return trimmed;
}

export function getAlertProviderConfig(
  env: Record<string, string | undefined> = process.env
): AlertProviderConfig {
  const ownerEmail = cleanEnvValue(env.OWNER_ALERT_EMAIL) || DEFAULT_OWNER_EMAIL;
  const rawPhone = cleanEnvValue(env.OWNER_ALERT_PHONE);
  const resendKey = cleanEnvValue(env.RESEND_API_KEY);
  const sendgridKey = cleanEnvValue(env.SENDGRID_API_KEY);
  const twilioSid = cleanEnvValue(env.TWILIO_ACCOUNT_SID);
  const twilioToken = cleanEnvValue(env.TWILIO_AUTH_TOKEN);
  const twilioFrom = cleanEnvValue(env.TWILIO_FROM_NUMBER);
  const fromEmail = cleanEnvValue(env.ALERT_FROM_EMAIL) || 'alerts@resend.dev';

  const parsedHour = Number(env.AUTO_INTEL_HOUR_UTC ?? '7');
  const scheduleHourUtc =
    Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 23 ? Math.floor(parsedHour) : 7;

  const emailProvider: 'resend' | 'sendgrid' | null = resendKey
    ? 'resend'
    : sendgridKey
      ? 'sendgrid'
      : null;

  const smsProvider: 'twilio' | null =
    twilioSid && twilioToken && twilioFrom && rawPhone ? 'twilio' : null;

  return {
    ownerEmail,
    ownerPhoneMasked: rawPhone ? maskPhone(rawPhone) : null,
    hasPhone: Boolean(rawPhone),
    emailProvider,
    smsProvider,
    fromEmail,
    scheduleHourUtc,
    cronProtected: Boolean(cleanEnvValue(env.CRON_SECRET)),
  };
}

export function formatIntelAlertSms(dispatch: AlertDispatchPayload): string {
  const topItems = (dispatch.categorizedItems || [])
    .filter((i) => i.title)
    .slice(0, 2)
    .map((i) => `• [${i.severity || 'Info'}] ${String(i.title).slice(0, 75)}`);

  const headline = (dispatch.headline || 'Daily Intelligence Dispatch').slice(0, 120);
  const lines = [
    `MERIDIAN INTEL (${dispatch.date})`,
    `Threat: ${dispatch.threatLevel || 'Guarded'}`,
    headline,
    ...topItems,
  ];
  const joined = lines.join('\n');
  return joined.length > 440 ? `${joined.slice(0, 437)}...` : joined;
}

export function formatIntelAlertEmail(dispatch: AlertDispatchPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const date = dispatch.date || nowIstDate();
  const threat = dispatch.threatLevel || 'Guarded';
  const headline = dispatch.headline || 'Daily Intelligence Dispatch';
  const summary = dispatch.executiveSummary || 'Daily intelligence digest compiled.';
  const items = (dispatch.categorizedItems || []).slice(0, 8);
  const watchpoints = (dispatch.priorityWatchpoints || []).slice(0, 5);
  const actions = (dispatch.recommendedActions || []).slice(0, 4);

  const subject = `[Meridian Desk · ${threat}] Daily Intels — ${date}: ${headline.slice(0, 70)}`;

  const textLines = [
    `MERIDIAN DESK — DAILY INTELS DISPATCH (${date})`,
    `Threat Level: ${threat}`,
    `Headline: ${headline}`,
    '',
    'EXECUTIVE SUMMARY',
    summary,
    '',
    ...(items.length > 0
      ? [
          'TOP CATEGORIZED INTELLIGENCE',
          ...items.map(
            (i) =>
              `- [${i.category || 'General'} | ${i.severity || 'Info'} | ${i.basis || 'OSINT'}] ${i.title || ''}\n  ${i.summary || ''}`
          ),
          '',
        ]
      : []),
    ...(watchpoints.length > 0
      ? ['PRIORITY WATCHPOINTS', ...watchpoints.map((w) => `- ${w}`), '']
      : []),
    ...(actions.length > 0
      ? ['RECOMMENDED ACTIONS', ...actions.map((a) => `- ${a}`), '']
      : []),
    dispatch.confidenceNote ? `Note: ${dispatch.confidenceNote}` : '',
  ].filter(Boolean);

  const threatColor =
    threat === 'Critical'
      ? '#b91c1c'
      : threat === 'High'
        ? '#c2410c'
        : threat === 'Elevated'
          ? '#b45309'
          : '#0f4c5c';

  const itemsHtml = items
    .map(
      (i) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #e2e8f0;vertical-align:top;">
          <div style="font-size:11px;font-weight:700;color:#0f4c5c;text-transform:uppercase;letter-spacing:0.04em;">
            ${escapeHtml(i.category || 'General')} · ${escapeHtml(i.severity || 'Info')} · ${escapeHtml(i.basis || 'OSINT')}
          </div>
          <div style="font-size:14px;font-weight:600;color:#0f172a;margin:3px 0;">
            ${escapeHtml(i.title || 'Untitled item')}
          </div>
          <div style="font-size:13px;color:#475569;line-height:1.45;">
            ${escapeHtml(i.summary || '')}
          </div>
          ${i.source ? `<div style="font-size:11px;color:#64748b;margin-top:4px;">Source: ${escapeHtml(i.source)}</div>` : ''}
        </td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#0b1220;padding:20px 24px;color:#ffffff;">
              <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#5eead4;font-weight:700;">Meridian Desk · Automated Daily Intels</div>
              <h1 style="margin:6px 0 8px;font-size:19px;line-height:1.3;font-weight:700;">${escapeHtml(headline)}</h1>
              <span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${threatColor};color:#ffffff;font-size:11px;font-weight:700;">
                Threat Level: ${escapeHtml(threat)} · ${escapeHtml(date)}
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px;">
              <h2 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;">Executive Summary</h2>
              <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#1e293b;">${escapeHtml(summary)}</p>
              ${
                items.length > 0
                  ? `<h2 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;">Top Intelligence Items</h2>
                     <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e2e8f0;border-radius:8px;border-collapse:collapse;margin-bottom:18px;">
                       ${itemsHtml}
                     </table>`
                  : ''
              }
              ${
                watchpoints.length > 0
                  ? `<h2 style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;">Priority Watchpoints</h2>
                     <ul style="margin:0 0 16px;padding-left:18px;font-size:13px;color:#334155;line-height:1.5;">
                       ${watchpoints.map((w) => `<li style="margin-bottom:4px;">${escapeHtml(w)}</li>`).join('')}
                     </ul>`
                  : ''
              }
              ${
                dispatch.confidenceNote
                  ? `<p style="margin:14px 0 0;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;font-size:11px;color:#475569;line-height:1.45;">${escapeHtml(dispatch.confidenceNote)}</p>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
              Automated daily alert generated by Meridian Desk OSINT Fusion.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

export async function sendDailyIntelAlerts(params: {
  dispatch: AlertDispatchPayload;
  automated?: boolean;
  env?: Record<string, string | undefined>;
}): Promise<AlertDeliveryRecord> {
  const env = params.env ?? process.env;
  const cfg = getAlertProviderConfig(env);
  const emailPayload = formatIntelAlertEmail(params.dispatch);
  const smsBody = formatIntelAlertSms(params.dispatch);

  let emailStatus: AlertDeliveryRecord['emailStatus'] = 'skipped';
  let emailDetail = 'No email secret configured (add RESEND_API_KEY or SENDGRID_API_KEY in Settings > Secrets).';

  if (cfg.emailProvider === 'resend') {
    const key = cleanEnvValue(env.RESEND_API_KEY);
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.fromEmail,
          to: [cfg.ownerEmail],
          subject: emailPayload.subject,
          text: emailPayload.text,
          html: emailPayload.html,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        emailStatus = 'sent';
        emailDetail = `Sent via Resend to ${cfg.ownerEmail}`;
      } else {
        const errText = (await res.text().catch(() => '')).slice(0, 180);
        emailStatus = 'failed';
        emailDetail = `Resend HTTP ${res.status}${errText ? `: ${errText}` : ''}`;
      }
    } catch (err) {
      emailStatus = 'failed';
      emailDetail = err instanceof Error ? err.message : 'Resend request failed';
    }
  } else if (cfg.emailProvider === 'sendgrid') {
    const key = cleanEnvValue(env.SENDGRID_API_KEY);
    try {
      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: cfg.ownerEmail }] }],
          from: { email: cfg.fromEmail, name: 'Meridian Desk Intels' },
          subject: emailPayload.subject,
          content: [
            { type: 'text/plain', value: emailPayload.text },
            { type: 'text/html', value: emailPayload.html },
          ],
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        emailStatus = 'sent';
        emailDetail = `Sent via SendGrid to ${cfg.ownerEmail}`;
      } else {
        const errText = (await res.text().catch(() => '')).slice(0, 180);
        emailStatus = 'failed';
        emailDetail = `SendGrid HTTP ${res.status}${errText ? `: ${errText}` : ''}`;
      }
    } catch (err) {
      emailStatus = 'failed';
      emailDetail = err instanceof Error ? err.message : 'SendGrid request failed';
    }
  }

  let smsStatus: AlertDeliveryRecord['smsStatus'] = 'skipped';
  let smsDetail =
    'No SMS secrets configured (add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, OWNER_ALERT_PHONE in Settings > Secrets).';

  if (cfg.smsProvider === 'twilio') {
    const sid = cleanEnvValue(env.TWILIO_ACCOUNT_SID);
    const token = cleanEnvValue(env.TWILIO_AUTH_TOKEN);
    const from = cleanEnvValue(env.TWILIO_FROM_NUMBER);
    const to = cleanEnvValue(env.OWNER_ALERT_PHONE);
    try {
      const auth = Buffer.from(`${sid}:${token}`).toString('base64');
      const form = new URLSearchParams({ From: from, To: to, Body: smsBody });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(10000),
        }
      );
      if (res.ok) {
        smsStatus = 'sent';
        smsDetail = `Sent via Twilio SMS to ${maskPhone(to)}`;
      } else {
        const errText = (await res.text().catch(() => '')).slice(0, 180);
        smsStatus = 'failed';
        smsDetail = `Twilio HTTP ${res.status}${errText ? `: ${errText}` : ''}`;
      }
    } catch (err) {
      smsStatus = 'failed';
      smsDetail = err instanceof Error ? err.message : 'Twilio SMS request failed';
    }
  }

  const record: AlertDeliveryRecord = {
    date: params.dispatch.date || nowIstDate(),
    sentAt: new Date().toISOString(),
    emailStatus,
    emailDetail,
    smsStatus,
    smsDetail,
    automated: Boolean(params.automated),
  };

  if (emailStatus === 'sent' || smsStatus === 'sent') {
    writePersistedState({ lastSentDate: record.date, lastDelivery: record });
  } else {
    const existing = readPersistedState();
    writePersistedState({ lastSentDate: existing.lastSentDate, lastDelivery: record });
  }

  return record;
}

export function getAlertStatus(
  env: Record<string, string | undefined> = process.env
): AlertStatusResponse {
  const cfg = getAlertProviderConfig(env);
  const persisted = readPersistedState();
  const missingSecrets: string[] = [];
  if (!cfg.emailProvider) missingSecrets.push('RESEND_API_KEY (or SENDGRID_API_KEY)');
  if (!cfg.smsProvider) {
    missingSecrets.push('TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER / OWNER_ALERT_PHONE');
  }
  const scheduleIst = formatUtcHourAsIst(cfg.scheduleHourUtc);
  return {
    ownerEmail: cfg.ownerEmail,
    ownerPhoneMasked: cfg.ownerPhoneMasked,
    emailConfigured: Boolean(cfg.emailProvider),
    emailProvider: cfg.emailProvider,
    smsConfigured: Boolean(cfg.smsProvider),
    smsProvider: cfg.smsProvider,
    scheduleHourUtc: cfg.scheduleHourUtc,
    scheduleLabel: `Daily at ${scheduleIst}`,
    cronProtected: cfg.cronProtected,
    schedulerActive: Boolean(schedulerTimer),
    lastSentDate: persisted.lastSentDate,
    lastDelivery: persisted.lastDelivery,
    nextScheduledCheck: scheduleIst,
    missingSecrets,
    hostingNote:
      'Runs automatically in the background while the server stays running. For scale-to-zero hosting, point a daily external cron job at POST /api/alerts/cron.',
  };
}

export function startDailyIntelScheduler(opts: {
  runDispatch: (date: string) => Promise<AlertDispatchPayload | null>;
}): void {
  if (schedulerTimer) return;

  const checkAndSend = async () => {
    if (schedulerRunning) return;
    const cfg = getAlertProviderConfig();
    if (!cfg.emailProvider && !cfg.smsProvider) {
      return;
    }
    const now = new Date();
    const todayIst = nowIstDate();
    const currentHourUtc = now.getUTCHours();
    if (currentHourUtc < cfg.scheduleHourUtc) return;

    const state = readPersistedState();
    if (state.lastSentDate === todayIst) return;

    schedulerRunning = true;
    try {
      const dispatch = await opts.runDispatch(todayIst);
      if (dispatch) {
        const record = await sendDailyIntelAlerts({ dispatch, automated: true });
        console.log(
          `[DailyIntelCron] ${todayIst} email=${record.emailStatus} sms=${record.smsStatus}`
        );
      }
    } catch (err) {
      console.error('[DailyIntelCron] Failed:', err instanceof Error ? err.message : err);
    } finally {
      schedulerRunning = false;
    }
  };

  initialTimer = setTimeout(() => {
    void checkAndSend();
  }, 45_000);
  if (typeof initialTimer.unref === 'function') initialTimer.unref();

  schedulerTimer = setInterval(() => {
    void checkAndSend();
  }, 15 * 60_000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}
