export const IST_TIMEZONE = 'Asia/Kolkata';
export const IST_OFFSET_MINUTES = 330;
export const IST_OFFSET_MS = IST_OFFSET_MINUTES * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function parseTimestamp(input?: Date | string | number | null): Date | null {
  if (input === undefined || input === null || input === '') return null;
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === 'number') {
    const d = new Date(input);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const trimmed = String(input).trim();
  if (!trimmed) return null;

  // Normalize "YYYY-MM-DD HH:MM[:SS] UTC" or "YYYY-MM-DD HH:MM[:SS] IST"
  let normalized = trimmed;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s+UTC$/i.test(trimmed)) {
    normalized = trimmed.replace(/\s+UTC$/i, ':00Z').replace(' ', 'T');
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\s+UTC$/i.test(trimmed)) {
    normalized = trimmed.replace(/\s+UTC$/i, 'Z').replace(' ', 'T');
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}\s+IST$/i.test(trimmed)) {
    normalized = trimmed.replace(/\s+IST$/i, ':00+05:30').replace(' ', 'T');
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\s+IST$/i.test(trimmed)) {
    normalized = trimmed.replace(/\s+IST$/i, '+05:30').replace(' ', 'T');
  } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed) && !trimmed.includes('T')) {
    normalized = trimmed.replace(' ', 'T');
  }

  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
}

function getShiftedIstDate(input?: Date | string | number | null): Date | null {
  const parsed = input === undefined ? new Date() : parseTimestamp(input);
  if (!parsed) return null;
  return new Date(parsed.getTime() + IST_OFFSET_MS);
}

/** Formats as 24-hour IST clock: "HH:MM:SS IST" (or "HH:MM IST" when includeSeconds=false). */
export function formatIstClock(
  input?: Date | string | number | null,
  includeSeconds = true
): string {
  const ist = getShiftedIstDate(input);
  if (!ist) return 'Unknown IST';
  const hh = pad2(ist.getUTCHours());
  const mm = pad2(ist.getUTCMinutes());
  if (!includeSeconds) return `${hh}:${mm} IST`;
  const ss = pad2(ist.getUTCSeconds());
  return `${hh}:${mm}:${ss} IST`;
}

/** Formats as compact 24-hour IST time: "HH:MM IST". */
export function formatIstShortTime(input?: Date | string | number | null): string {
  return formatIstClock(input, false);
}

/** Formats calendar date in IST: "YYYY-MM-DD". */
export function formatIstDate(input?: Date | string | number | null): string {
  const ist = getShiftedIstDate(input);
  if (!ist) return 'Unknown Date';
  const yyyy = ist.getUTCFullYear();
  const mo = pad2(ist.getUTCMonth() + 1);
  const dd = pad2(ist.getUTCDate());
  return `${yyyy}-${mo}-${dd}`;
}

/** Formats full 24-hour IST date & time: "YYYY-MM-DD HH:MM IST". */
export function formatIstDateTime(input?: Date | string | number | null): string {
  const ist = getShiftedIstDate(input);
  if (!ist) return 'Unknown IST';
  const yyyy = ist.getUTCFullYear();
  const mo = pad2(ist.getUTCMonth() + 1);
  const dd = pad2(ist.getUTCDate());
  const hh = pad2(ist.getUTCHours());
  const mm = pad2(ist.getUTCMinutes());
  return `${yyyy}-${mo}-${dd} ${hh}:${mm} IST`;
}

/** Formats a UTC hour (0-23) into 24-hour IST "HH:MM IST" (e.g. 7 UTC -> "12:30 IST"). */
export function formatUtcHourAsIst(utcHour: number): string {
  const safeHour = Number.isFinite(utcHour) ? ((Math.floor(utcHour) % 24) + 24) % 24 : 7;
  const totalMinutes = safeHour * 60 + IST_OFFSET_MINUTES;
  const istHour = Math.floor(totalMinutes / 60) % 24;
  const istMinute = totalMinutes % 60;
  return `${pad2(istHour)}:${pad2(istMinute)} IST`;
}

export function nowIstLabel(): string {
  return formatIstDateTime(new Date());
}

export function nowIstClock(includeSeconds = true): string {
  return formatIstClock(new Date(), includeSeconds);
}

export function nowIstDate(): string {
  return formatIstDate(new Date());
}
