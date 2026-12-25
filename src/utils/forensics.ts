export interface ReceivedHop {
  index: number;
  raw: string;
  fromHost: string;
  byHost: string;
  ipv4s: string[];
  timestamp: string;
}

export interface AuthVerdicts {
  spf: string;
  dkim: string;
  dmarc: string;
}

export interface ParsedEmailHeaders {
  from: string;
  to: string;
  replyTo: string;
  returnPath: string;
  subject: string;
  date: string;
  messageId: string;
  authResults: AuthVerdicts;
  hops: ReceivedHop[];
  uniqueIps: string[];
  headerCount: number;
}

function unfoldHeaders(raw: string): Array<{ name: string; value: string }> {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const entries: Array<{ name: string; value: string }> = [];

  for (const line of lines) {
    if (line.trim() === '') {
      // Stop at blank line separating headers from body
      if (entries.length > 0) break;
      continue;
    }
    if (/^[ \t]/.test(line) && entries.length > 0) {
      entries[entries.length - 1].value += ' ' + line.trim();
    } else {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const name = line.slice(0, colonIdx).trim();
        const value = line.slice(colonIdx + 1).trim();
        entries.push({ name, value });
      }
    }
  }
  return entries;
}

function extractIpv4(text: string): string[] {
  const matches = text.match(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

function extractVerdict(authHeader: string, key: 'spf' | 'dkim' | 'dmarc'): string {
  const regex = new RegExp(`\\b${key}=([a-zA-Z]+)`, 'i');
  const match = authHeader.match(regex);
  return match ? match[1].toLowerCase() : 'none';
}

export function parseEmailHeaders(raw: string): ParsedEmailHeaders {
  const entries = unfoldHeaders(raw);
  const getFirst = (target: string): string =>
    entries.find((e) => e.name.toLowerCase() === target.toLowerCase())?.value ?? '';

  const authCombined = entries
    .filter(
      (e) =>
        e.name.toLowerCase() === 'authentication-results' ||
        e.name.toLowerCase() === 'received-spf'
    )
    .map((e) => e.value)
    .join(' ');

  const spfRaw = extractVerdict(authCombined, 'spf');
  const spfFallback =
    spfRaw !== 'none'
      ? spfRaw
      : (getFirst('received-spf').split(/\s+/)[0] || 'none').toLowerCase();

  const receivedRaw = entries
    .filter((e) => e.name.toLowerCase() === 'received')
    .map((e) => e.value)
    .reverse(); // Chronological order: originating hop first

  const ipSet = new Set<string>();
  const hops: ReceivedHop[] = receivedRaw.map((value, idx) => {
    const fromMatch = value.match(/\bfrom\s+([^\s(;]+)/i);
    const byMatch = value.match(/\bby\s+([^\s(;]+)/i);
    const semiIdx = value.lastIndexOf(';');
    const timestamp = semiIdx !== -1 ? value.slice(semiIdx + 1).trim() : '';
    const ipv4s = extractIpv4(value);
    ipv4s.forEach((ip) => ipSet.add(ip));
    return {
      index: idx + 1,
      raw: value,
      fromHost: fromMatch ? fromMatch[1] : 'Unknown host',
      byHost: byMatch ? byMatch[1] : 'Unknown relay',
      ipv4s,
      timestamp,
    };
  });

  extractIpv4(authCombined).forEach((ip) => ipSet.add(ip));

  return {
    from: getFirst('from'),
    to: getFirst('to'),
    replyTo: getFirst('reply-to'),
    returnPath: getFirst('return-path'),
    subject: getFirst('subject'),
    date: getFirst('date'),
    messageId: getFirst('message-id'),
    authResults: {
      spf: spfFallback,
      dkim: extractVerdict(authCombined, 'dkim'),
      dmarc: extractVerdict(authCombined, 'dmarc'),
    },
    hops,
    uniqueIps: Array.from(ipSet),
    headerCount: entries.length,
  };
}

export type PivotTargetType = 'domain' | 'ip' | 'email' | 'username' | 'unknown';

export interface OsintPivotLink {
  label: string;
  category: string;
  description: string;
  url: string;
}

export function classifyPivotInput(raw: string): PivotTargetType {
  const input = raw.trim();
  if (!input) return 'unknown';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)) return 'email';
  if (/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/.test(input)) {
    return 'ip';
  }
  const stripped = input.replace(/^https?:\/\//i, '').split('/')[0];
  if (/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}$/.test(stripped)) return 'domain';
  if (/^[a-zA-Z0-9_.-]{3,40}$/.test(input)) return 'username';
  return 'unknown';
}

export function normalizeDomain(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, '').split('/')[0].toLowerCase();
}

export function buildOsintPivots(raw: string): {
  type: PivotTargetType;
  target: string;
  links: OsintPivotLink[];
} {
  const trimmed = raw.trim();
  const type = classifyPivotInput(trimmed);
  const encoded = encodeURIComponent(trimmed);

  if (type === 'domain') {
    const domain = normalizeDomain(trimmed);
    const encDom = encodeURIComponent(domain);
    return {
      type,
      target: domain,
      links: [
        {
          label: 'Certificate Transparency (crt.sh)',
          category: 'Infrastructure',
          description: 'Enumerate TLS certificates and historical subdomains.',
          url: `https://crt.sh/?q=%25.${encDom}`,
        },
        {
          label: 'ICANN Lookup (RDAP / WHOIS)',
          category: 'Registration',
          description: 'Check registrar, nameservers, and registration timestamps.',
          url: `https://lookup.icann.org/en/lookup?name=${encDom}`,
        },
        {
          label: 'Wayback Machine Archive',
          category: 'Historical',
          description: 'Review archived snapshots and page changes over time.',
          url: `https://web.archive.org/web/*/${encDom}`,
        },
        {
          label: 'Security & DNS (urlscan.io)',
          category: 'Technical',
          description: 'Inspect publicly indexed HTTP requests, IPs, and DOM snapshots.',
          url: `https://urlscan.io/search/#domain%3A${encDom}`,
        },
        {
          label: 'Shodan Host Search',
          category: 'Exposure',
          description: 'Identify publicly exposed services referencing this hostname.',
          url: `https://www.shodan.io/search?query=hostname%3A${encDom}`,
        },
        {
          label: 'Open Web Documents (Google)',
          category: 'Documents',
          description: 'Search indexed PDF, spreadsheet, and report files on this domain.',
          url: `https://www.google.com/search?q=site%3A${encDom}+(filetype%3Apdf+OR+filetype%3Axlsx+OR+filetype%3Adocx)`,
        },
      ],
    };
  }

  if (type === 'ip') {
    return {
      type,
      target: trimmed,
      links: [
        {
          label: 'Shodan IP Profile',
          category: 'Exposure',
          description: 'Review open ports, banners, ASN, and reverse DNS records.',
          url: `https://www.shodan.io/host/${encoded}`,
        },
        {
          label: 'Censys Host Lookup',
          category: 'Infrastructure',
          description: 'Inspect TLS certificates, autonomous systems, and services.',
          url: `https://search.censys.io/hosts/${encoded}`,
        },
        {
          label: 'BGP Hurricane Electric',
          category: 'Routing',
          description: 'Examine BGP announcements, prefix owners, and peering paths.',
          url: `https://bgp.he.net/ip/${encoded}`,
        },
        {
          label: 'RDAP / ARIN Registry',
          category: 'Allocation',
          description: 'Identify network block holder and abuse contact details.',
          url: `https://search.arin.net/rdap/?query=${encoded}`,
        },
        {
          label: 'AbuseIPDB Reputation',
          category: 'History',
          description: 'Check community-reported abuse history and ASN classification.',
          url: `https://www.abuseipdb.com/check/${encoded}`,
        },
      ],
    };
  }

  if (type === 'email') {
    const domain = trimmed.split('@')[1]?.toLowerCase() ?? '';
    return {
      type,
      target: trimmed,
      links: [
        {
          label: 'Exact Public Mentions',
          category: 'Open Web',
          description: 'Check public press releases, academic papers, or registries.',
          url: `https://www.google.com/search?q=%22${encoded}%22`,
        },
        {
          label: 'Domain Registration (ICANN)',
          category: 'Infrastructure',
          description: `Verify registrar and mail infrastructure for ${domain}.`,
          url: `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(domain)}`,
        },
        {
          label: 'Archive Search (Wayback)',
          category: 'Historical',
          description: `Inspect archived content for parent domain ${domain}.`,
          url: `https://web.archive.org/web/*/${encodeURIComponent(domain)}`,
        },
        {
          label: 'GitHub Public Commit Search',
          category: 'Code',
          description: 'Locate public repositories or commit references.',
          url: `https://github.com/search?q=%22${encoded}%22&type=code`,
        },
      ],
    };
  }

  if (type === 'username') {
    return {
      type,
      target: trimmed,
      links: [
        {
          label: 'Open Web Exact Match',
          category: 'Open Web',
          description: 'Search public profiles, forums, and quoted references.',
          url: `https://www.google.com/search?q=%22${encoded}%22`,
        },
        {
          label: 'GitHub User Search',
          category: 'Code',
          description: 'Locate public repositories, organizations, and developer activity.',
          url: `https://github.com/search?q=${encoded}&type=users`,
        },
        {
          label: 'Reddit Public References',
          category: 'Community',
          description: 'Check public posts or mentions matching the handle.',
          url: `https://www.reddit.com/search/?q=%22${encoded}%22`,
        },
        {
          label: 'News Archive Search',
          category: 'Media',
          description: 'Check indexed news coverage referencing this identifier.',
          url: `https://news.google.com/search?q=%22${encoded}%22`,
        },
      ],
    };
  }

  return { type: 'unknown', target: trimmed, links: [] };
}
