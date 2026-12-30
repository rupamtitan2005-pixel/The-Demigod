import type {
  ConfidenceRating,
  EntityType,
  OsintProcessingStatus,
  PublicOsintRecord,
  PublicOsintSourceType,
  SourceOriginLayer,
  TimelineCategory,
} from '../types/intel';

export interface PublicSourceCatalogItem {
  id: string;
  name: string;
  sourceType: PublicOsintSourceType;
  defaultLayer: SourceOriginLayer;
  baseUrl: string;
  feedUrl?: string;
  discoverProviderId?: 'federal_register' | 'openalex' | 'crossref' | 'worldbank_docs' | 'gov_uk' | 'gleif' | 'gdelt';
  jurisdiction: string;
  complianceNote: string;
  supportsRss: boolean;
}

export const PUBLIC_SOURCE_TYPES: PublicOsintSourceType[] = [
  'Government Website',
  'International Organization',
  'Official Statistics',
  'Public News Feed',
  'Academic Publication',
  'Corporate Disclosure',
  'Trade Database',
  'Open Registry',
  'Permitted Public Source',
];

export const SOURCE_ORIGIN_LAYERS: SourceOriginLayer[] = [
  'Primary Source',
  'Secondary Reporting',
  'Analyst Interpretation',
];

export const OSINT_PROCESSING_STATUSES: OsintProcessingStatus[] = [
  'Collected',
  'Extracted',
  'Translated',
  'Entities Extracted',
  'Verified',
  'Policy Blocked',
  'Unavailable',
];

export const LAWFUL_PUBLIC_SOURCE_CATALOG: PublicSourceCatalogItem[] = [
  {
    id: 'cat-fedreg',
    name: 'US Federal Register API',
    sourceType: 'Government Website',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://www.federalregister.gov',
    discoverProviderId: 'federal_register',
    jurisdiction: 'United States',
    complianceNote: 'Official public API of federal rules, notices & executive orders. No auth required.',
    supportsRss: true,
  },
  {
    id: 'cat-govuk',
    name: 'GOV.UK Official Publications',
    sourceType: 'Government Website',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://www.gov.uk',
    discoverProviderId: 'gov_uk',
    jurisdiction: 'United Kingdom',
    complianceNote: 'Open Government Licence (OGL v3) public content API.',
    supportsRss: true,
  },
  {
    id: 'cat-eurlex',
    name: 'EUR-Lex Official Journal',
    sourceType: 'Government Website',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://eur-lex.europa.eu',
    feedUrl: 'https://eur-lex.europa.eu/EN/display-feed.rss?rssId=162',
    jurisdiction: 'European Union',
    complianceNote: 'Official EU legal gazette RSS feed. Standard attribution required.',
    supportsRss: true,
  },
  {
    id: 'cat-wb-docs',
    name: 'World Bank Documents & Reports',
    sourceType: 'International Organization',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://documents.worldbank.org',
    discoverProviderId: 'worldbank_docs',
    jurisdiction: 'Global / Multilateral',
    complianceNote: 'CC BY 4.0 Open Data & Documents public API.',
    supportsRss: false,
  },
  {
    id: 'cat-un-news',
    name: 'UN News Global Dispatch RSS',
    sourceType: 'International Organization',
    defaultLayer: 'Secondary Reporting',
    baseUrl: 'https://news.un.org',
    feedUrl: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml',
    jurisdiction: 'Global / United Nations',
    complianceNote: 'Official United Nations RSS syndication feed.',
    supportsRss: true,
  },
  {
    id: 'cat-wb-stats',
    name: 'World Bank Open Data Indicators',
    sourceType: 'Official Statistics',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://data.worldbank.org',
    jurisdiction: 'Global / 217 Economies',
    complianceNote: 'Open statistical API integrated with Country Intelligence module.',
    supportsRss: false,
  },
  {
    id: 'cat-gdelt',
    name: 'GDELT Project Doc API',
    sourceType: 'Public News Feed',
    defaultLayer: 'Secondary Reporting',
    baseUrl: 'https://www.gdeltproject.org',
    discoverProviderId: 'gdelt',
    jurisdiction: 'Global Media',
    complianceNote: 'Public event & news index; always inspect underlying source provenance.',
    supportsRss: false,
  },
  {
    id: 'cat-bbc-rss',
    name: 'BBC World Public RSS',
    sourceType: 'Public News Feed',
    defaultLayer: 'Secondary Reporting',
    baseUrl: 'https://www.bbc.com/news/world',
    feedUrl: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    jurisdiction: 'Global',
    complianceNote: 'Official public RSS headlines & summaries; respect source copyright.',
    supportsRss: true,
  },
  {
    id: 'cat-openalex',
    name: 'OpenAlex Scholarly Works',
    sourceType: 'Academic Publication',
    defaultLayer: 'Secondary Reporting',
    baseUrl: 'https://openalex.org',
    discoverProviderId: 'openalex',
    jurisdiction: 'Global Research',
    complianceNote: 'CC0 open catalog of peer-reviewed papers, preprints & institutional citations.',
    supportsRss: false,
  },
  {
    id: 'cat-crossref',
    name: 'Crossref DOI Metadata Registry',
    sourceType: 'Academic Publication',
    defaultLayer: 'Secondary Reporting',
    baseUrl: 'https://www.crossref.org',
    discoverProviderId: 'crossref',
    jurisdiction: 'Global Research',
    complianceNote: 'Public DOI bibliographic API; respects polite User-Agent identification.',
    supportsRss: false,
  },
  {
    id: 'cat-gleif',
    name: 'GLEIF Global LEI Registry',
    sourceType: 'Corporate Disclosure',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://search.gleif.org',
    discoverProviderId: 'gleif',
    jurisdiction: 'Global Corporate',
    complianceNote: 'CC0 official Legal Entity Identifier registry for cross-border corporate transparency.',
    supportsRss: false,
  },
  {
    id: 'cat-sec-edgar',
    name: 'SEC EDGAR Public Filings RSS',
    sourceType: 'Corporate Disclosure',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://www.sec.gov/edgar',
    feedUrl: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&owner=include&count=20&output=atom',
    jurisdiction: 'United States',
    complianceNote: 'Public corporate 8-K/10-K disclosure filings with mandatory User-Agent compliance.',
    supportsRss: true,
  },
  {
    id: 'cat-un-comtrade',
    name: 'UN Comtrade Public Portal',
    sourceType: 'Trade Database',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://comtradeplus.un.org',
    jurisdiction: 'Global Merchandise Trade',
    complianceNote: 'Official bilateral HS-code trade database.',
    supportsRss: false,
  },
  {
    id: 'cat-rdap',
    name: 'ICANN RDAP Public Registry',
    sourceType: 'Open Registry',
    defaultLayer: 'Primary Source',
    baseUrl: 'https://lookup.icann.org',
    jurisdiction: 'Internet Infrastructure',
    complianceNote: 'Registration Data Access Protocol (RFC 9083); avoids unnecessary personal contact collection.',
    supportsRss: false,
  },
];

export function validatePublicHttpUrl(
  rawUrl: string
): { ok: true; url: URL; hostname: string } | { ok: false; reason: string } {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Invalid URL syntax. Provide a complete https:// or http:// URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      ok: false,
      reason: `Unsupported URL scheme "${parsed.protocol}". Only public http:// and https:// URLs are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'Authenticated URLs containing embedded credentials are blocked by collection policy.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'URL hostname is missing.' };
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('::ffff:127.') ||
    host.startsWith('::ffff:10.') ||
    host.startsWith('::ffff:192.168.')
  ) {
    return {
      ok: false,
      reason: `Blocked internal/loopback hostname "${host}" for security & lawful public-source compliance.`,
    };
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return {
        ok: false,
        reason: `Blocked private or link-local IP address "${host}".`,
      };
    }
  } else if (!host.includes('.')) {
    return {
      ok: false,
      reason: `Unqualified internal hostname "${host}" is not permitted.`,
    };
  }

  return { ok: true, url: parsed, hostname: host };
}

const TRACKING_PARAM_PREFIXES = ['utm_', 'mc_', 'pk_'];
const TRACKING_PARAMS_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'yclid',
  'ref_src',
  'ref_url',
  'igshid',
]);

export function canonicalizeOsintUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    const kept = new URLSearchParams();
    const entries = Array.from(parsed.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
    for (const [k, v] of entries) {
      const lowerKey = k.toLowerCase();
      if (TRACKING_PARAMS_EXACT.has(lowerKey)) continue;
      if (TRACKING_PARAM_PREFIXES.some((p) => lowerKey.startsWith(p))) continue;
      kept.append(k, v);
    }
    const qs = kept.toString();
    parsed.search = qs ? `?${qs}` : '';
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function computeContentFingerprint(rawText: string): string {
  const normalized = (rawText || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${partA}${partB}`;
}

function tokenizeNormalized(text: string): Set<string> {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  matchId?: string;
  matchTitle?: string;
  reason?: string;
  similarityPct: number;
}

export function detectDuplicateOsintRecord(
  candidate: {
    id?: string;
    sourceUrl: string;
    title: string;
    originalText: string;
  },
  existing: PublicOsintRecord[]
): DuplicateCheckResult {
  const candCanonical = canonicalizeOsintUrl(candidate.sourceUrl);
  const candHash = computeContentFingerprint(candidate.originalText);
  const candTextTokens = tokenizeNormalized(`${candidate.title} ${candidate.originalText}`);
  const candTitleTokens = tokenizeNormalized(candidate.title);

  for (const rec of existing) {
    if (candidate.id && rec.id === candidate.id) continue;

    const recCanonical = rec.canonicalUrl || canonicalizeOsintUrl(rec.sourceUrl);
    if (candCanonical && recCanonical && candCanonical === recCanonical && /^https?:\/\//i.test(candCanonical)) {
      return {
        isDuplicate: true,
        matchId: rec.id,
        matchTitle: rec.title,
        reason: 'Exact canonical URL already collected',
        similarityPct: 100,
      };
    }

    if (candidate.originalText.trim().length >= 30 && rec.contentHash && rec.contentHash === candHash) {
      return {
        isDuplicate: true,
        matchId: rec.id,
        matchTitle: rec.title,
        reason: 'Identical extracted source text fingerprint',
        similarityPct: 100,
      };
    }

    const recTextTokens = tokenizeNormalized(`${rec.title} ${rec.originalText}`);
    const textSim = jaccardSimilarity(candTextTokens, recTextTokens);
    if (candTextTokens.size >= 8 && textSim >= 0.8) {
      return {
        isDuplicate: true,
        matchId: rec.id,
        matchTitle: rec.title,
        reason: `High text overlap (${Math.round(textSim * 100)}%)`,
        similarityPct: Math.round(textSim * 100),
      };
    }

    const recTitleTokens = tokenizeNormalized(rec.title);
    const titleSim = jaccardSimilarity(candTitleTokens, recTitleTokens);
    if (candTitleTokens.size >= 4 && titleSim >= 0.9 && textSim >= 0.55) {
      return {
        isDuplicate: true,
        matchId: rec.id,
        matchTitle: rec.title,
        reason: `Matching headline and overlapping body (${Math.round(titleSim * 100)}% title similarity)`,
        similarityPct: Math.round(titleSim * 100),
      };
    }
  }

  return { isDuplicate: false, similarityPct: 0 };
}

export interface ParsedRobotsRules {
  matchedAgent: string;
  allowRules: string[];
  disallowRules: string[];
  crawlDelaySec?: number;
}

export function parseRobotsTxt(rawRobotsText: string, targetAgent = 'MeridianDesk'): ParsedRobotsRules {
  const lines = (rawRobotsText || '').split(/\r?\n/);
  interface AgentGroup {
    agents: string[];
    allow: string[];
    disallow: string[];
    crawlDelaySec?: number;
  }
  const groups: AgentGroup[] = [];
  let currentGroup: AgentGroup | null = null;
  let lastWasDirective = false;

  for (const rawLine of lines) {
    const noComment = rawLine.replace(/#.*$/, '').trim();
    if (!noComment) {
      lastWasDirective = false;
      continue;
    }
    const colonIdx = noComment.indexOf(':');
    if (colonIdx === -1) continue;
    const field = noComment.slice(0, colonIdx).trim().toLowerCase();
    const value = noComment.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (!currentGroup || lastWasDirective) {
        currentGroup = { agents: [], allow: [], disallow: [] };
        groups.push(currentGroup);
      }
      currentGroup.agents.push(value.toLowerCase());
      lastWasDirective = false;
    } else if (currentGroup) {
      lastWasDirective = true;
      if (field === 'disallow') {
        if (value) currentGroup.disallow.push(value);
      } else if (field === 'allow') {
        if (value) currentGroup.allow.push(value);
      } else if (field === 'crawl-delay') {
        const num = Number(value);
        if (Number.isFinite(num) && num >= 0) currentGroup.crawlDelaySec = num;
      }
    }
  }

  const targetLower = targetAgent.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a === targetLower || targetLower.includes(a) && a !== '*'));
  const wildcard = groups.filter((g) => g.agents.includes('*'));
  const chosen = specific.length > 0 ? specific : wildcard;

  const allowRules: string[] = [];
  const disallowRules: string[] = [];
  let crawlDelaySec: number | undefined;
  for (const g of chosen) {
    allowRules.push(...g.allow);
    disallowRules.push(...g.disallow);
    if (g.crawlDelaySec !== undefined) crawlDelaySec = g.crawlDelaySec;
  }

  return {
    matchedAgent: specific.length > 0 ? targetAgent : wildcard.length > 0 ? '*' : 'none',
    allowRules,
    disallowRules,
    crawlDelaySec,
  };
}

function robotsPatternMatches(pattern: string, path: string): boolean {
  if (!pattern) return false;
  const endsAnchor = pattern.endsWith('$');
  const body = endsAnchor ? pattern.slice(0, -1) : pattern;
  const escaped = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  const regex = new RegExp(`^${escaped}${endsAnchor ? '$' : ''}`);
  return regex.test(path);
}

export function isPathAllowedByRobots(
  rules: ParsedRobotsRules,
  pathAndQuery: string
): { allowed: boolean; matchedRule?: string; crawlDelaySec?: number } {
  const path = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
  let bestLen = -1;
  let bestAllowed = true;
  let matchedRule: string | undefined;

  for (const dis of rules.disallowRules) {
    if (robotsPatternMatches(dis, path)) {
      if (dis.length > bestLen) {
        bestLen = dis.length;
        bestAllowed = false;
        matchedRule = `Disallow: ${dis}`;
      }
    }
  }

  for (const alw of rules.allowRules) {
    if (robotsPatternMatches(alw, path)) {
      // RFC 9309: Allow wins over equal-length or shorter Disallow
      if (alw.length >= bestLen) {
        bestLen = alw.length;
        bestAllowed = true;
        matchedRule = `Allow: ${alw}`;
      }
    }
  }

  return {
    allowed: bestAllowed,
    matchedRule,
    crawlDelaySec: rules.crawlDelaySec,
  };
}

export function decodeHtmlXmlEntities(input: string): string {
  return (input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, num: string) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function stripTagsClean(input: string): string {
  return decodeHtmlXmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

export interface ParsedFeedItem {
  title: string;
  url: string;
  publishedAt: string;
  author: string;
  summary: string;
}

export interface ParsedFeedResult {
  feedTitle: string;
  feedType: 'rss' | 'atom' | 'none';
  items: ParsedFeedItem[];
}

export function parseRssOrAtomFeed(xmlText: string, feedUrl = ''): ParsedFeedResult {
  const raw = (xmlText || '').trim();
  if (!raw || (!/<rss[\s>]/i.test(raw) && !/<feed[\s>]/i.test(raw) && !/<rdf:RDF[\s>]/i.test(raw))) {
    return { feedTitle: '', feedType: 'none', items: [] };
  }

  const isAtom = /<feed[\s>]/i.test(raw) && /<entry[\s>]/i.test(raw);
  const items: ParsedFeedItem[] = [];

  if (isAtom) {
    const headerChunk = raw.split(/<entry[\s>]/i)[0] || '';
    const feedTitle = stripTagsClean(extractXmlTag(headerChunk, 'title'));
    const entryRegex = /<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi;
    let m: RegExpExecArray | null;
    while ((m = entryRegex.exec(raw)) !== null && items.length < 25) {
      const chunk = m[1];
      const title = stripTagsClean(extractXmlTag(chunk, 'title'));
      const altLinkMatch =
        chunk.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) ||
        chunk.match(/<link[^>]*href=["']([^"']+)["']/i);
      const url = decodeHtmlXmlEntities(altLinkMatch?.[1] || extractXmlTag(chunk, 'id')).trim();
      const rawDate = extractXmlTag(chunk, 'published') || extractXmlTag(chunk, 'updated');
      const authorBlock = extractXmlTag(chunk, 'author');
      const author = stripTagsClean(extractXmlTag(authorBlock, 'name') || authorBlock);
      const summary = stripTagsClean(extractXmlTag(chunk, 'content') || extractXmlTag(chunk, 'summary'));
      if (title && url) {
        items.push({
          title,
          url: resolveRelativeOrAbsolute(url, feedUrl),
          publishedAt: normalizeIsoOrDate(rawDate),
          author,
          summary: summary || title,
        });
      }
    }
    return { feedTitle, feedType: 'atom', items };
  }

  const channelHeader = raw.split(/<item[\s>]/i)[0] || '';
  const feedTitle = stripTagsClean(extractXmlTag(channelHeader, 'title'));
  const itemRegex = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(raw)) !== null && items.length < 25) {
    const chunk = m[1];
    const title = stripTagsClean(extractXmlTag(chunk, 'title'));
    const link = decodeHtmlXmlEntities(extractXmlTag(chunk, 'link') || extractXmlTag(chunk, 'guid')).trim();
    const rawDate = extractXmlTag(chunk, 'pubDate') || extractXmlTag(chunk, 'dc:date') || extractXmlTag(chunk, 'published');
    const author = stripTagsClean(
      extractXmlTag(chunk, 'dc:creator') || extractXmlTag(chunk, 'author') || extractXmlTag(chunk, 'source')
    );
    const desc = stripTagsClean(
      extractXmlTag(chunk, 'content:encoded') || extractXmlTag(chunk, 'description')
    );
    if (title && link) {
      items.push({
        title,
        url: resolveRelativeOrAbsolute(link, feedUrl),
        publishedAt: normalizeIsoOrDate(rawDate),
        author,
        summary: desc || title,
      });
    }
  }
  return { feedTitle, feedType: 'rss', items };
}

function resolveRelativeOrAbsolute(candidate: string, base: string): string {
  try {
    return base ? new URL(candidate, base).toString() : candidate;
  } catch {
    return candidate;
  }
}

export function normalizeIsoOrDate(rawDate: string): string {
  const cleaned = (rawDate || '').trim();
  if (!cleaned) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(cleaned)) {
    return cleaned.slice(0, 10);
  }
  const parsed = Date.parse(cleaned);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return '';
}

export interface ExtractedHtmlDocument {
  title: string;
  author: string;
  publishedAt: string;
  language: string;
  originalText: string;
  noindexRestricted: boolean;
  paywallSuspected: boolean;
}

function readMetaContent(html: string, names: string[]): string {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const r1 = new RegExp(
      `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
      'i'
    );
    const m1 = html.match(r1);
    if (m1?.[1]) return decodeHtmlXmlEntities(m1[1]).trim();

    const r2 = new RegExp(
      `<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${escaped}["']`,
      'i'
    );
    const m2 = html.match(r2);
    if (m2?.[1]) return decodeHtmlXmlEntities(m2[1]).trim();
  }
  return '';
}

export function extractPlainTextFromHtml(htmlText: string): ExtractedHtmlDocument {
  const html = htmlText || '';
  const robotsMeta = readMetaContent(html, ['robots', 'googlebot']).toLowerCase();
  const noindexRestricted =
    robotsMeta.includes('noindex') || robotsMeta.includes('noarchive') || robotsMeta.includes('noai');

  const contentTier = readMetaContent(html, ['article:content_tier']).toLowerCase();
  const htmlLangMatch = html.match(/<html[^>]+lang=["']([a-zA-Z-]+)["']/i);
  const language = htmlLangMatch?.[1]?.slice(0, 12) || 'en';

  const ogTitle = readMetaContent(html, ['og:title', 'twitter:title']);
  const tagTitle = stripTagsClean(extractXmlTag(html, 'title'));
  const title = ogTitle || tagTitle;

  const author = readMetaContent(html, ['author', 'article:author', 'dc.creator', 'parsely-author']);
  const rawPubDate =
    readMetaContent(html, [
      'article:published_time',
      'og:updated_time',
      'publishdate',
      'date',
      'dc.date',
      'dc.date.issued',
    ]) || (html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1] ?? '');
  const publishedAt = normalizeIsoOrDate(rawPubDate);

  // Strip executable and non-content elements
  const cleanedHtml = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');

  const articleMatch = cleanedHtml.match(/<article(?:\s[^>]*)?>([\s\S]*?)<\/article>/i);
  const mainMatch = cleanedHtml.match(/<main(?:\s[^>]*)?>([\s\S]*?)<\/main>/i);
  const bodyMatch = cleanedHtml.match(/<body(?:\s[^>]*)?>([\s\S]*?)<\/body>/i);

  const primaryBlock =
    articleMatch && stripTagsClean(articleMatch[1]).length > 160
      ? articleMatch[1]
      : mainMatch && stripTagsClean(mainMatch[1]).length > 160
        ? mainMatch[1]
        : bodyMatch
          ? bodyMatch[1]
          : cleanedHtml;

  const withBreaks = primaryBlock
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote|section)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');

  const lines = decodeHtmlXmlEntities(withBreaks.replace(/<[^>]+>/g, ' '))
    .split(/\n+/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const originalText = lines.join('\n\n').slice(0, 14000);
  const lowerBody = originalText.toLowerCase();
  const paywallSuspected =
    contentTier === 'locked' ||
    (originalText.length < 700 &&
      /(subscribe to continue reading|sign in to read|create a free account to continue|members-only content)/i.test(
        lowerBody
      ));

  return {
    title,
    author,
    publishedAt,
    language,
    originalText,
    noindexRestricted,
    paywallSuspected,
  };
}

export interface OsintSearchFilters {
  country: string;
  subjectQuery: string;
  dateFrom: string;
  dateTo: string;
  sourceType: 'All' | PublicOsintSourceType;
  sourceLayer: 'All' | SourceOriginLayer;
  confidence: 'All' | ConfidenceRating;
  processingStatus: 'All' | OsintProcessingStatus;
  hideDuplicates?: boolean;
}

export function filterOsintRecords(
  records: PublicOsintRecord[],
  filters: OsintSearchFilters
): PublicOsintRecord[] {
  const queryLower = filters.subjectQuery.trim().toLowerCase();
  const countryLower = filters.country.trim().toLowerCase();

  return records.filter((rec) => {
    if (filters.hideDuplicates && rec.duplicateOfId) return false;

    if (countryLower && countryLower !== 'all') {
      const matchCountry =
        rec.countryId?.toLowerCase() === countryLower ||
        rec.countryLabel.toLowerCase().includes(countryLower);
      if (!matchCountry) return false;
    }

    if (filters.sourceType !== 'All' && rec.sourceType !== filters.sourceType) {
      return false;
    }

    if (filters.sourceLayer !== 'All' && rec.sourceLayer !== filters.sourceLayer) {
      return false;
    }

    if (filters.confidence !== 'All' && rec.confidence !== filters.confidence) {
      return false;
    }

    if (filters.processingStatus !== 'All' && rec.processingStatus !== filters.processingStatus) {
      return false;
    }

    const compareDate = (rec.publishedAt || rec.collectedAt.slice(0, 10)).slice(0, 10);
    if (filters.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(compareDate) && compareDate < filters.dateFrom) {
      return false;
    }
    if (filters.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(compareDate) && compareDate > filters.dateTo) {
      return false;
    }

    if (queryLower) {
      const haystack = [
        rec.id,
        rec.title,
        rec.sourceName,
        rec.sourceUrl,
        rec.countryLabel,
        rec.originalText,
        rec.translatedText || '',
        rec.analystInterpretation,
        ...rec.subjectTags,
        ...rec.extractedEntities.map((e) => `${e.name} ${e.role}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(queryLower)) return false;
    }

    return true;
  });
}

export interface ConstructedTimelineItem {
  id: string;
  date: string;
  title: string;
  category: TimelineCategory;
  description: string;
  recordId: string;
  recordTitle: string;
  sourceName: string;
  sourceUrl: string;
  sourceLayer: SourceOriginLayer;
  isExtractedEvent: boolean;
}

export function buildChronologicalTimeline(
  records: PublicOsintRecord[],
  order: 'desc' | 'asc' = 'desc'
): ConstructedTimelineItem[] {
  const out: ConstructedTimelineItem[] = [];
  for (const rec of records) {
    if (rec.extractedEvents.length > 0) {
      for (const ev of rec.extractedEvents) {
        out.push({
          id: `${rec.id}::${ev.id}`,
          date: ev.date || rec.publishedAt || rec.collectedAt.slice(0, 10),
          title: ev.title,
          category: ev.category,
          description: ev.description,
          recordId: rec.id,
          recordTitle: rec.title,
          sourceName: rec.sourceName,
          sourceUrl: rec.sourceUrl,
          sourceLayer: rec.sourceLayer,
          isExtractedEvent: true,
        });
      }
    } else if (rec.publishedAt) {
      out.push({
        id: `${rec.id}::pub`,
        date: rec.publishedAt,
        title: rec.title,
        category:
          rec.sourceType === 'Government Website' || rec.sourceType === 'International Organization'
            ? 'Political'
            : rec.sourceType === 'Trade Database' || rec.sourceType === 'Official Statistics'
              ? 'Economic'
              : 'Diplomatic',
        description: rec.originalText.slice(0, 220),
        recordId: rec.id,
        recordTitle: rec.title,
        sourceName: rec.sourceName,
        sourceUrl: rec.sourceUrl,
        sourceLayer: rec.sourceLayer,
        isExtractedEvent: false,
      });
    }
  }

  out.sort((a, b) =>
    order === 'asc' ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)
  );
  return out;
}

export interface CrossSourceComparisonSummary {
  recordCount: number;
  uniqueSources: number;
  primaryCount: number;
  secondaryCount: number;
  interpretationOnlyCount: number;
  dateRangeLabel: string;
  sharedEntities: Array<{
    name: string;
    type: EntityType;
    recordIds: string[];
    sourceNames: string[];
  }>;
  divergenceFlags: string[];
  corroborationAssessment: string;
}

export function compareOsintRecords(records: PublicOsintRecord[]): CrossSourceComparisonSummary {
  const uniqueSources = new Set(
    records.map((r) => r.sourceName.trim().toLowerCase()).filter(Boolean)
  ).size;
  const primaryCount = records.filter((r) => r.sourceLayer === 'Primary Source').length;
  const secondaryCount = records.filter((r) => r.sourceLayer === 'Secondary Reporting').length;
  const interpretationOnlyCount = records.filter(
    (r) => r.sourceLayer === 'Analyst Interpretation'
  ).length;

  const validDates = records
    .map((r) => r.publishedAt)
    .filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d))
    .sort();
  const dateRangeLabel =
    validDates.length === 0
      ? 'No publication dates recorded'
      : validDates[0] === validDates[validDates.length - 1]
        ? validDates[0]
        : `${validDates[0]} → ${validDates[validDates.length - 1]}`;

  const entityIndex = new Map<
    string,
    { name: string; type: EntityType; recordIds: Set<string>; sourceNames: Set<string> }
  >();

  for (const rec of records) {
    for (const ent of rec.extractedEntities) {
      const key = ent.name.trim().toLowerCase();
      if (!key) continue;
      if (!entityIndex.has(key)) {
        entityIndex.set(key, {
          name: ent.name.trim(),
          type: ent.type,
          recordIds: new Set(),
          sourceNames: new Set(),
        });
      }
      const entry = entityIndex.get(key)!;
      entry.recordIds.add(rec.id);
      entry.sourceNames.add(rec.sourceName);
    }
  }

  const sharedEntities = Array.from(entityIndex.values())
    .filter((e) => e.recordIds.size >= 2)
    .map((e) => ({
      name: e.name,
      type: e.type,
      recordIds: Array.from(e.recordIds),
      sourceNames: Array.from(e.sourceNames),
    }))
    .sort((a, b) => b.recordIds.length - a.recordIds.length);

  const divergenceFlags: string[] = [];
  if (records.length >= 2 && uniqueSources < 2) {
    divergenceFlags.push(
      'All selected records originate from the same source organization; independent external corroboration is still required.'
    );
  }
  if (records.length >= 2 && primaryCount === 0) {
    divergenceFlags.push(
      'Comparison contains zero Primary Source records (only Secondary Reporting or Analyst Interpretation).'
    );
  }
  if (records.some((r) => r.robotsStatus === 'Disallowed by robots.txt' || r.processingStatus === 'Policy Blocked')) {
    divergenceFlags.push(
      'One or more items were restricted by crawl/access policy; verify complete primary text manually if legally permitted.'
    );
  }
  const hasHighSpread =
    validDates.length >= 2 &&
    (new Date(validDates[validDates.length - 1]).getTime() - new Date(validDates[0]).getTime()) /
      86_400_000 >
      60;
  if (hasHighSpread) {
    divergenceFlags.push(
      `Publication dates span > 60 days (${dateRangeLabel}); check for policy changes between earlier and newer reporting.`
    );
  }

  const corroborationAssessment =
    records.length < 2
      ? 'Select at least 2 public-source records to run a cross-source comparison.'
      : primaryCount >= 1 && uniqueSources >= 2 && sharedEntities.length >= 1
        ? `Cross-source convergence detected across ${uniqueSources} independent sources (${primaryCount} Primary, ${sharedEntities.length} shared entities).`
        : uniqueSources >= 2
          ? `Multiple sources (${uniqueSources}) present, though primary-source anchoring or overlapping entities remain limited.`
          : 'Single-publisher cluster only; treat findings as provisional pending independent source confirmation.';

  return {
    recordCount: records.length,
    uniqueSources,
    primaryCount,
    secondaryCount,
    interpretationOnlyCount,
    dateRangeLabel,
    sharedEntities,
    divergenceFlags,
    corroborationAssessment,
  };
}

export { normalizePublicOsintToEvidence } from './analysisEngine';
