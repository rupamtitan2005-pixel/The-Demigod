import { GoogleGenAI } from '@google/genai/web';
import { computeOrbitalTrack, type TleRecord } from '../src/utils/orbital';
import {
  getAlertProviderConfig,
  getAlertStatus,
  sendDailyIntelAlerts,
  type AlertDispatchPayload,
} from './dailyIntelCron';
import {
  getRoomSnapshot,
  relayRoomSignal,
  removeRoomPeer,
  upsertRoomPeer,
  type RtcSignalRecord,
} from './rtcSignaling';
import { formatIstDateTime, nowIstDate } from '../src/utils/time';
import { classifyFlightScope, type TravelScope } from '../src/utils/telemetry';
import { GLOBAL_RAIL_CORRIDORS, interpolateCorridorPosition } from '../src/data/globalRailCatalog';

export const PERMISSIONS_POLICY_HEADER =
  'camera=(self), microphone=(self), geolocation=(self), display-capture=(self), autoplay=(self), clipboard-write=(self)';

export interface ApiRequestInput {
  method: string;
  pathname: string;
  query: Record<string, string>;
  body: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  apiKey?: string;
}

export interface ApiResponseOutput {
  status: number;
  data: unknown;
}

interface LiveArticle {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  description: string;
}

let cachedAiKey = '';
let cachedAiClient: GoogleGenAI | null = null;
let cachedAudioKey = '';
let cachedAudioClient: GoogleGenAI | null = null;

const AI_CACHE_MAX_ENTRIES = 120;
const aiResponseCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();

const TOPIC_IMAGE_CACHE_MAX = 48;
const topicImageCache = new Map<
  string,
  {
    expiresAt: number;
    imageDataUrl: string;
    secondaryImageDataUrl?: string;
    compiledCaption?: string;
    attribution?: string;
    sourceUrl?: string;
    promptUsed: string;
    generatedAt: string;
  }
>();

function getCachedAiJson(cacheKey: string): Record<string, unknown> | null {
  const entry = aiResponseCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    aiResponseCache.delete(cacheKey);
    return null;
  }
  return entry.data;
}

function setCachedAiJson(cacheKey: string, data: Record<string, unknown>, ttlMs: number): void {
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, data });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resolveApiKey(rawKey?: string): string | null {
  const key = (rawKey || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

export async function handleApiRequest({
  method,
  pathname: rawPathname,
  query,
  body,
  apiKey: rawApiKey,
  headers: requestHeaders,
}: ApiRequestInput): Promise<ApiResponseOutput> {
  const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') : rawPathname;
  const apiKey = resolveApiKey(rawApiKey);
  const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };
  const getHeader = (name: string) => {
    if (!requestHeaders) return undefined;
    const foundKey = Object.keys(requestHeaders).find((k) => k.toLowerCase() === name.toLowerCase());
    return foundKey ? requestHeaders[foundKey] : undefined;
  };

  // Batch Live Flight Route & Registry Enrichment (HexDB open aviation DB with 15-min cache)
  if (method === 'POST' && pathname === '/api/live/enrich-routes') {
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 16) : [];
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };
    const routeCacheKey = '__meridian_hexdb_route_cache_v1__';
    const g = globalThis as unknown as Record<string, Map<string, { ts: number; val: Record<string, unknown> }> | undefined>;
    if (!g[routeCacheKey]) g[routeCacheKey] = new Map();
    const routeCache = g[routeCacheKey]!;

    const lookupAirportMini = async (icao: string) => {
      if (!icao || icao.length < 3) return null;
      try {
        const r = await fetch(`https://hexdb.io/api/v1/airport/icao/${encodeURIComponent(icao)}`, {
          headers,
          signal: AbortSignal.timeout(3500),
        });
        if (!r.ok) return { icao, name: icao };
        const a = (await r.json()) as { icao?: string; iata?: string; airport?: string };
        return {
          icao: a.icao || icao,
          iata: a.iata || undefined,
          name: a.airport || icao,
        };
      } catch {
        return { icao, name: icao };
      }
    };

    const routes: Record<string, {
      origin?: string;
      originName?: string;
      destination?: string;
      destinationName?: string;
      rawRoute?: string;
      registration?: string;
      owner?: string;
      model?: string;
    }> = {};

    await Promise.allSettled(
      rawItems.map(async (item) => {
        if (!item || typeof item !== 'object') return;
        const rec = item as { id?: unknown; callsign?: unknown; hex?: unknown };
        const id = typeof rec.id === 'string' ? rec.id : '';
        const callsign = typeof rec.callsign === 'string' ? rec.callsign.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
        const hex = typeof rec.hex === 'string' ? rec.hex.trim().toUpperCase().replace(/[^A-F0-9]/g, '') : '';
        if (!id || (!callsign && !hex)) return;

        const cacheKey = `${callsign}|${hex}`;
        const cached = routeCache.get(cacheKey);
        if (cached && Date.now() - cached.ts < 15 * 60_000) {
          routes[id] = cached.val as typeof routes[string];
          return;
        }

        const [rtJson, acJson] = await Promise.all([
          callsign.length >= 3
            ? fetch(`https://hexdb.io/api/v1/route/icao/${encodeURIComponent(callsign)}`, {
                headers,
                signal: AbortSignal.timeout(4000),
              }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            : Promise.resolve(null),
          hex.length >= 4
            ? fetch(`https://hexdb.io/api/v1/aircraft/${encodeURIComponent(hex)}`, {
                headers,
                signal: AbortSignal.timeout(4000),
              }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            : Promise.resolve(null),
        ]);

        const rt = rtJson as { route?: string } | null;
        const ac = acJson as { Registration?: string; RegisteredOwners?: string; Type?: string } | null;
        let origin: string | undefined;
        let originName: string | undefined;
        let destination: string | undefined;
        let destinationName: string | undefined;

        if (rt?.route && typeof rt.route === 'string') {
          const parts = rt.route.trim().toUpperCase().split('-').filter(Boolean);
          if (parts.length >= 2) {
            const [origA, destA] = await Promise.all([
              lookupAirportMini(parts[0]),
              lookupAirportMini(parts[parts.length - 1]),
            ]);
            origin = origA ? (origA.iata ? `${origA.iata}/${origA.icao}` : origA.icao) : parts[0];
            originName = origA?.name;
            destination = destA ? (destA.iata ? `${destA.iata}/${destA.icao}` : destA.icao) : parts[parts.length - 1];
            destinationName = destA?.name;
          }
        }

        const entry = {
          origin,
          originName,
          destination,
          destinationName,
          rawRoute: rt?.route || undefined,
          registration: ac?.Registration || undefined,
          owner: ac?.RegisteredOwners || undefined,
          model: ac?.Type || undefined,
        };
        routeCache.set(cacheKey, { ts: Date.now(), val: entry });
        routes[id] = entry;
      })
    );

    return {
      status: 200,
      data: { routes, enrichedAt: new Date().toISOString() },
    };
  }

  // Health Check Endpoint
  if (method === 'GET' && pathname === '/api/health') {
    return {
      status: 200,
      data: {
        ok: true,
        geminiConfigured: Boolean(apiKey),
      },
    };
  }

  // Global Domestic & International Railway Lines / Corridors Catalog
  if (method === 'GET' && pathname === '/api/live/rail-network') {
    const countryFilter = (query.country || '').trim().toLowerCase();
    const scopeFilter = (query.scope || 'all').trim().toLowerCase();
    const corridors = GLOBAL_RAIL_CORRIDORS.filter((c) => {
      if (scopeFilter === 'domestic' && c.scope !== 'domestic') return false;
      if (scopeFilter === 'international' && c.scope !== 'international') return false;
      if (countryFilter) {
        const matchCountry =
          c.country.toLowerCase().includes(countryFilter) ||
          c.countries.some((cn) => cn.toLowerCase().includes(countryFilter)) ||
          c.name.toLowerCase().includes(countryFilter);
        if (!matchCountry) return false;
      }
      return true;
    });
    return {
      status: 200,
      data: {
        fetchedAt: new Date().toISOString(),
        tileOverlayUrl: 'https://a.tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png',
        total: corridors.length,
        domesticCount: corridors.filter((c) => c.scope === 'domestic').length,
        internationalCount: corridors.filter((c) => c.scope === 'international').length,
        corridors,
      },
    };
  }

  // Live World Bank Country Indicators
  if (method === 'GET' && pathname === '/api/live/country') {
    const iso = (query.iso || '').trim().toUpperCase();
    if (!/^[A-Z]{2,3}$/.test(iso)) {
      return {
        status: 400,
        data: { error: 'Valid ISO-2 or ISO-3 country code is required.' },
      };
    }

    const defs: Array<{
      code: string;
      label: string;
      category: 'Economy' | 'Demographics' | 'Trade' | 'Energy' | 'Governance' | 'Environment';
      unit: string;
      format: (v: number) => string;
    }> = [
      { code: 'NY.GDP.MKTP.CD', label: 'GDP (Current USD)', category: 'Economy', unit: 'USD', format: (v) => (v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : `$${(v / 1e6).toFixed(0)}M`) },
      { code: 'NY.GDP.MKTP.KD.ZG', label: 'GDP Growth (Annual %)', category: 'Economy', unit: '%', format: (v) => `${v.toFixed(2)}%` },
      { code: 'SP.POP.TOTL', label: 'Total Population', category: 'Demographics', unit: 'people', format: (v) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${Math.round(v).toLocaleString('en-US')}`) },
      { code: 'FP.CPI.TOTL.ZG', label: 'Inflation (CPI %)', category: 'Economy', unit: '%', format: (v) => `${v.toFixed(2)}%` },
      { code: 'SL.UEM.TOTL.ZS', label: 'Unemployment Rate', category: 'Economy', unit: '%', format: (v) => `${v.toFixed(1)}%` },
      { code: 'MS.MIL.XPND.GD.ZS', label: 'Military Expenditure (% GDP)', category: 'Governance', unit: '% GDP', format: (v) => `${v.toFixed(2)}%` },
    ];

    const indicators: Array<{
      category: 'Economy' | 'Demographics' | 'Trade' | 'Energy' | 'Governance' | 'Environment';
      label: string;
      value: string;
      unit: string;
      year: string;
      source: string;
    }> = [];

    await Promise.allSettled(
      defs.map(async (def) => {
        const resp = await fetch(
          `https://api.worldbank.org/v2/country/${encodeURIComponent(iso)}/indicator/${def.code}?format=json&per_page=5`,
          { headers, signal: AbortSignal.timeout(5500) }
        );
        if (!resp.ok) return;
        const json = (await resp.json()) as unknown;
        if (!Array.isArray(json) || !Array.isArray(json[1])) return;
        const row = (json[1] as Array<{ value?: number | null; date?: string }>).find(
          (item) => typeof item.value === 'number' && Number.isFinite(item.value)
        );
        if (!row || typeof row.value !== 'number') return;
        indicators.push({
          category: def.category,
          label: def.label,
          value: def.format(row.value),
          unit: def.unit,
          year: String(row.date || new Date().getFullYear()),
          source: 'World Bank Open Data API',
        });
      })
    );

    return {
      status: 200,
      data: {
        iso,
        fetchedAt: new Date().toISOString(),
        indicators,
      },
    };
  }

  // Live Intelligence News Sweep (POST)
  if (method === 'POST' && pathname === '/api/intel/news') {
    const q = typeof body.query === 'string' ? body.query.trim() : '';
    const region = typeof body.region === 'string' ? body.region.trim() : '';
    const focus = typeof body.focus === 'string' ? body.focus.trim() : 'General';
    if (q.length < 3) {
      return {
        status: 400,
        data: { error: 'Search query must be at least 3 characters long.' },
      };
    }

    const searchTerms = region ? `${q} ${region}` : q;
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(searchTerms)}&hl=en-US&gl=US&ceid=US:en`;
    const sources: Array<{ title: string; url: string; source?: string; publishedAt?: string }> = [];

    try {
      const resp = await fetch(rssUrl, { headers, signal: AbortSignal.timeout(6500) });
      if (resp.ok) {
        const xml = await resp.text();
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        let match: RegExpExecArray | null;
        while ((match = itemRegex.exec(xml)) !== null && sources.length < 10) {
          const chunk = match[1];
          const title = decodeXmlEntities(extractTag(chunk, 'title'));
          const link = decodeXmlEntities(extractTag(chunk, 'link') || extractTag(chunk, 'guid'));
          const source = decodeXmlEntities(extractTag(chunk, 'source'));
          const pubDate = decodeXmlEntities(extractTag(chunk, 'pubDate'));
          if (title && link) {
            sources.push({
              title,
              url: link,
              source: source || 'Google News RSS',
              publishedAt: pubDate ? new Date(pubDate).toISOString() : undefined,
            });
          }
        }
      }
    } catch {
      // handled gracefully below
    }

    let summary =
      sources.length > 0
        ? `Retrieved ${sources.length} live headlines for "${q}"${region ? ` (${region})` : ''} focused on ${focus}. Top coverage: ${sources
            .slice(0, 3)
            .map((s) => s.title)
            .join(' • ')}.`
        : `No recent RSS items matched "${q}"${region ? ` (${region})` : ''}. Try broadening the query or region filter.`;

    if (apiKey && sources.length > 0) {
      const ai = getGeminiClient(apiKey);
      if (ai) {
        try {
          const interaction = await withTimeout(
            ai.interactions.create({
              model: 'gemini-helium',
              input: `Summarize these live headlines for query "${q}" (region: ${region || 'Global'}, focus: ${focus}) in 3 crisp OSINT sentences. Rely strictly on these headlines.\n${sources
                .slice(0, 8)
                .map((s, i) => `${i + 1}. ${s.title} (${s.source || 'News'})`)
                .join('\n')}`,
              system_instruction: 'Concise OSINT news analyst. Reply immediately with 3 short factual sentences.',
              generation_config: { thinking_level: 'minimal' },
              store: false,
            }),
            12000,
            'Gemini summary timed out'
          );
          if (interaction.output_text?.trim()) {
            summary = interaction.output_text.trim();
          }
        } catch {
          // keep deterministic RSS summary fallback
        }
      }
    }

    return {
      status: 200,
      data: {
        query: q,
        region,
        focus,
        summary,
        sources,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // Live RSS News Sweep
  if (method === 'GET' && pathname === '/api/live/news') {
    const feeds = [
      'https://feeds.bbci.co.uk/news/world/rss.xml',
      'https://rss.cnn.com/rss/edition_world.rss',
      'https://www.aljazeera.com/xml/rss/all.rss',
    ];
    const articles: LiveArticle[] = [];
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Research Workbench)' };

    await Promise.allSettled(
      feeds.map(async (feedUrl) => {
        const resp = await fetch(feedUrl, { headers, signal: AbortSignal.timeout(5000) });
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        let match: RegExpExecArray | null;
        let count = 0;
        while ((match = itemRegex.exec(xml)) !== null && count < 8) {
          const chunk = match[1];
          const title = decodeXmlEntities(extractTag(chunk, 'title'));
          const link = decodeXmlEntities(extractTag(chunk, 'link') || extractTag(chunk, 'guid'));
          const pubDate = decodeXmlEntities(extractTag(chunk, 'pubDate'));
          const description = decodeXmlEntities(extractTag(chunk, 'description'));
          if (title && link) {
            articles.push({
              title,
              url: link,
              source: feedUrl.includes('bbci') ? 'BBC World' : feedUrl.includes('cnn') ? 'CNN World' : 'Al Jazeera',
              publishedAt: pubDate ? new Date(pubDate).toISOString() : new Date().toISOString(),
              description: description || title,
            });
            count++;
          }
        }
      })
    );

    articles.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
    return {
      status: 200,
      data: {
        fetchedAt: new Date().toISOString(),
        articles: articles.slice(0, 24),
      },
    };
  }

  // Live Aviation, Maritime AIS & Orbital Tracking Feed
  if (method === 'GET' && pathname === '/api/live/tracks') {
    const isViewportScan = Boolean(query.lat && query.lng);
    const qLat = Number(query.lat || 0);
    const qLng = Number(query.lng || 0);
    const qDist = Number(query.dist || 300);
    const nowUnix = Math.floor(Date.now() / 1000);

    const tracks: LiveTrackRecord[] = [];
    const orgCounts = {
      flights: 0,
      militaryFlights: 0,
      domesticFlights: 0,
      internationalFlights: 0,
      vessels: 0,
      satellites: 0,
      trains: 0,
      domesticTrains: 0,
      internationalTrains: 0,
      referenceCorridors: 0,
    };
    const feedStatus: Record<string, string> = {};
    const seenAircraft = new Set<string>();

    interface LiveTrackPoint {
      lat: number;
      lng: number;
      timestamp: string;
      label?: string;
    }

    interface LiveTrackRecord {
      id: string;
      callsign: string;
      type: 'flight' | 'satellite' | 'vessel' | 'submarine' | 'train';
      lat: number;
      lng: number;
      heading: number;
      speedKnots: number;
      altitudeMeters: number;
      originCountry: string;
      organization?: string;
      registration?: string;
      aircraftOrVesselType?: string;
      origin?: string;
      destination?: string;
      imo?: string;
      mmsi?: string;
      squawk?: string;
      military?: boolean;
      scope?: TravelScope;
      routeLabel: string;
      etaUtc: string;
      lastContactUtc: string;
      source: string;
      verifiedLive: boolean;
      status: string;
      path: LiveTrackPoint[];
    }

    // 35-second full sweep cache + per-domain 20-minute last-known-good resilient cache
    const globalCacheKey = '__meridian_global_tracks_cache_v5__';
    const domainCacheKey = '__meridian_domain_tracks_cache_v5__';
    const g = globalThis as unknown as Record<string, unknown>;
    const cachedGlobal = g[globalCacheKey] as { ts: number; data: unknown } | undefined;
    if (!isViewportScan && cachedGlobal && Date.now() - cachedGlobal.ts < 35_000) {
      return { status: 200, data: cachedGlobal.data };
    }

    type DomainCacheEntry = { ts: number; tracks: LiveTrackRecord[]; milCount?: number };
    const domainCache = (g[domainCacheKey] as {
      flights?: DomainCacheEntry;
      vessels?: DomainCacheEntry;
      satellites?: DomainCacheEntry;
      trains?: DomainCacheEntry;
    }) || {};
    g[domainCacheKey] = domainCache;

    const AIRLINE_ORG: Record<string, string> = {
      DAL: 'Delta Air Lines',
      UAL: 'United Airlines',
      AAL: 'American Airlines',
      SWA: 'Southwest Airlines',
      JBU: 'JetBlue Airways',
      ACA: 'Air Canada',
      BAW: 'British Airways',
      RYR: 'Ryanair',
      EZY: 'easyJet',
      VIR: 'Virgin Atlantic',
      DLH: 'Lufthansa',
      AFR: 'Air France',
      KLM: 'KLM Royal Dutch',
      FIN: 'Finnair',
      SAS: 'Scandinavian Airlines',
      AZA: 'ITA Airways',
      IBE: 'Iberia',
      UAE: 'Emirates',
      QTR: 'Qatar Airways',
      ETD: 'Etihad Airways',
      GFA: 'Gulf Air',
      OMA: 'Oman Air',
      SVA: 'Saudia',
      THY: 'Turkish Airlines',
      RJA: 'Royal Jordanian',
      MSR: 'EgyptAir',
      IGO: 'IndiGo',
      AIC: 'Air India',
      VTI: 'Air India / Vistara',
      SEJ: 'SpiceJet',
      AXB: 'Air India Express',
      AKJ: 'Akasa Air',
      PIA: 'Pakistan International',
      SIA: 'Singapore Airlines',
      MAS: 'Malaysia Airlines',
      THA: 'Thai Airways',
      CPA: 'Cathay Pacific',
      ANA: 'All Nippon Airways',
      JAL: 'Japan Airlines',
      KAL: 'Korean Air',
      CCA: 'Air China',
      CSN: 'China Southern',
      CES: 'China Eastern',
      EVA: 'EVA Air',
      CAL: 'China Airlines',
      QFA: 'Qantas',
      JST: 'Jetstar',
      ANZ: 'Air New Zealand',
      TAM: 'LATAM Brasil',
      GLO: 'GOL Linhas Aéreas',
      SAA: 'South African Airways',
      KQA: 'Kenya Airways',
      FDX: 'FedEx Express',
      UPS: 'UPS Airlines',
      CLX: 'Cargolux',
    };

    const MILITARY_CALLSIGNS: Record<string, string> = {
      RCH: 'US Air Mobility Command (REACH)',
      CNV: 'US Naval Air Transport (CONVOY)',
      VM: 'US Marine Corps Aviation',
      RRR: 'Royal Air Force Transport (RRR)',
      GAF: 'German Air Force (GAF)',
      FAF: 'French Air and Space Force (FAF)',
      CFC: 'Royal Canadian Air Force (Mil)',
      ASY: 'Royal Australian Air Force (Mil)',
      IAM: 'Italian Air Force (Mil)',
      IFC: 'Indian Air Force (Mil)',
      NATO: 'NATO AWACS / Command (Mil)',
    };

    const AIRLINE_COUNTRY: Record<string, string> = {
      DAL: 'United States', UAL: 'United States', AAL: 'United States', SWA: 'United States', JBU: 'United States', FDX: 'United States', UPS: 'United States', RCH: 'United States', CNV: 'United States',
      ACA: 'Canada', CFC: 'Canada',
      BAW: 'United Kingdom', EZY: 'United Kingdom', VIR: 'United Kingdom', RRR: 'United Kingdom',
      DLH: 'Germany', GAF: 'Germany',
      AFR: 'France', FAF: 'France',
      KLM: 'Netherlands',
      FIN: 'Finland',
      IBE: 'Spain',
      AZA: 'Italy', IAM: 'Italy',
      UAE: 'United Arab Emirates', ETD: 'United Arab Emirates',
      QTR: 'Qatar', QAF: 'Qatar',
      SVA: 'Saudi Arabia',
      THY: 'Turkey',
      MSR: 'Egypt',
      IGO: 'India', AIC: 'India', VTI: 'India', SEJ: 'India', AXB: 'India', AKJ: 'India', IFC: 'India',
      PIA: 'Pakistan',
      SIA: 'Singapore',
      MAS: 'Malaysia',
      THA: 'Thailand',
      CPA: 'Hong Kong',
      ANA: 'Japan', JAL: 'Japan',
      KAL: 'South Korea',
      CCA: 'China', CSN: 'China', CES: 'China',
      EVA: 'Taiwan', CAL: 'Taiwan',
      QFA: 'Australia', JST: 'Australia', ASY: 'Australia',
      TAM: 'Brazil', GLO: 'Brazil',
      SAA: 'South Africa',
    };

    const inferCountryFromHexOrCallsign = (hex: string, callsign: string, reg: string | undefined, hubLabel: string): string => {
      const p3 = callsign.slice(0, 3).toUpperCase();
      if (AIRLINE_COUNTRY[p3]) return `${AIRLINE_COUNTRY[p3]} · ${hubLabel}`;
      if (reg) {
        const upReg = reg.toUpperCase();
        if (upReg.startsWith('VT-')) return `India · ${hubLabel}`;
        if (upReg.startsWith('G-')) return `United Kingdom · ${hubLabel}`;
        if (upReg.startsWith('A7-')) return `Qatar · ${hubLabel}`;
        if (upReg.startsWith('A6-')) return `United Arab Emirates · ${hubLabel}`;
        if (upReg.startsWith('9V-')) return `Singapore · ${hubLabel}`;
        if (upReg.startsWith('D-')) return `Germany · ${hubLabel}`;
        if (upReg.startsWith('F-')) return `France · ${hubLabel}`;
        if (upReg.startsWith('PH-')) return `Netherlands · ${hubLabel}`;
        if (upReg.startsWith('OH-')) return `Finland · ${hubLabel}`;
        if (upReg.startsWith('VH-')) return `Australia · ${hubLabel}`;
        if (upReg.startsWith('JA')) return `Japan · ${hubLabel}`;
        if (upReg.startsWith('N') && /^N\d/.test(upReg)) return `United States · ${hubLabel}`;
      }
      const hexNum = Number.parseInt(hex, 16);
      if (Number.isFinite(hexNum)) {
        if (hexNum >= 0x800000 && hexNum <= 0x803fff) return `India · ${hubLabel}`;
        if (hexNum >= 0x400000 && hexNum <= 0x43ffff) return `United Kingdom · ${hubLabel}`;
        if (hexNum >= 0xa00000 && hexNum <= 0xafffff) return `United States · ${hubLabel}`;
        if (hexNum >= 0x3c0000 && hexNum <= 0x3fffff) return `Germany · ${hubLabel}`;
        if (hexNum >= 0x380000 && hexNum <= 0x3bffff) return `France · ${hubLabel}`;
        if (hexNum >= 0x480000 && hexNum <= 0x487fff) return `Netherlands · ${hubLabel}`;
        if (hexNum >= 0x460000 && hexNum <= 0x467fff) return `Finland · ${hubLabel}`;
        if (hexNum >= 0x896000 && hexNum <= 0x896fff) return `United Arab Emirates · ${hubLabel}`;
        if (hexNum >= 0x06a000 && hexNum <= 0x06a3ff) return `Qatar · ${hubLabel}`;
        if (hexNum >= 0x768000 && hexNum <= 0x76ffff) return `Singapore · ${hubLabel}`;
        if (hexNum >= 0x840000 && hexNum <= 0x87ffff) return `Japan · ${hubLabel}`;
        if (hexNum >= 0x780000 && hexNum <= 0x7bffff) return `China · ${hubLabel}`;
        if (hexNum >= 0x7c0000 && hexNum <= 0x7fffff) return `Australia · ${hubLabel}`;
        if (hexNum >= 0xe40000 && hexNum <= 0xe7ffff) return `Brazil · ${hubLabel}`;
        if (hexNum >= 0xc00000 && hexNum <= 0xc3ffff) return `Canada · ${hubLabel}`;
      }
      return hubLabel;
    };

    const SHIP_TYPE_LABEL = (code: number): string => {
      if (code >= 80 && code <= 89) return 'Tanker';
      if (code >= 70 && code <= 79) return 'Cargo / Container';
      if (code >= 60 && code <= 69) return 'Passenger';
      if (code >= 40 && code <= 49) return 'High Speed Craft';
      if (code === 30) return 'Fishing';
      if (code === 52) return 'Tug';
      return 'Commercial Vessel';
    };

    const decodeOrgFromCallsign = (cs: string, isMil: boolean): string => {
      const p3 = cs.slice(0, 3).toUpperCase();
      if (isMil) {
        for (const [k, name] of Object.entries(MILITARY_CALLSIGNS)) {
          if (p3.startsWith(k) || cs.toUpperCase().includes(k)) return name;
        }
        return 'State Military Aviation';
      }
      return AIRLINE_ORG[p3] || `${p3} Commercial Operator`;
    };

    const projectForward = (
      lat: number,
      lng: number,
      headingDeg: number,
      speedKt: number,
      baseUnix: number,
      offsetsMin: number[]
    ): LiveTrackPoint[] => {
      const pts: LiveTrackPoint[] = [
        {
          lat: Number(lat.toFixed(4)),
          lng: Number(lng.toFixed(4)),
          timestamp: new Date(baseUnix * 1000).toISOString(),
          label: 'Live Fix',
        },
      ];
      if (speedKt <= 5) return pts;
      const rad = (headingDeg * Math.PI) / 180;
      // 1 knot = 1.852 km/h = 0.03087 km/min
      const speedKmMin = speedKt * 0.03087;
      const kmPerLat = 111.32;

      for (const m of offsetsMin) {
        const distKm = speedKmMin * m;
        const dLat = (distKm * Math.cos(rad)) / kmPerLat;
        const dLng = (distKm * Math.sin(rad)) / (kmPerLat * Math.cos((lat * Math.PI) / 180));
        const nextLat = Math.max(-85, Math.min(85, lat + dLat));
        const nextLng = ((lng + dLng + 180) % 360) - 180;
        pts.push({
          lat: Number(nextLat.toFixed(4)),
          lng: Number(nextLng.toFixed(4)),
          timestamp: new Date((baseUnix + m * 60) * 1000).toISOString(),
          label: `+${m}m`,
        });
      }
      return pts;
    };

    // 1. Real Aircraft via ADSB.lol with automatic OpenData ADSB.fi fallback per hub
    const adsbHubs: Array<{ label: string; url: string; fallbackUrl: string; cap: number }> = isViewportScan
      ? [
          {
            label: 'Viewport',
            url: `https://api.adsb.lol/v2/point/${qLat.toFixed(2)}/${qLng.toFixed(2)}/${qDist}`,
            fallbackUrl: `https://opendata.adsb.fi/api/v2/lat/${qLat.toFixed(2)}/lon/${qLng.toFixed(2)}/dist/${Math.min(250, Math.max(25, qDist))}`,
            cap: 140,
          },
        ]
      : [
          { label: 'Global Mil', url: 'https://api.adsb.lol/v2/mil', fallbackUrl: 'https://opendata.adsb.fi/api/v2/mil', cap: 65 },
          { label: 'LADD / Masked', url: 'https://api.adsb.lol/v2/ladd', fallbackUrl: 'https://opendata.adsb.fi/api/v2/mil', cap: 20 },
          { label: 'Europe', url: 'https://api.adsb.lol/v2/point/50.0/10.0/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/50.0/lon/10.0/dist/250', cap: 24 },
          { label: 'US East', url: 'https://api.adsb.lol/v2/point/40.7/-74.0/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/40.7/lon/-74.0/dist/250', cap: 22 },
          { label: 'US West', url: 'https://api.adsb.lol/v2/point/34.0/-118.2/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/34.0/lon/-118.2/dist/250', cap: 18 },
          { label: 'Middle East', url: 'https://api.adsb.lol/v2/point/25.2/55.3/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/25.2/lon/55.3/dist/250', cap: 18 },
          { label: 'South Asia', url: 'https://api.adsb.lol/v2/point/22.5/78.9/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/22.5/lon/78.9/dist/250', cap: 18 },
          { label: 'SE Asia', url: 'https://api.adsb.lol/v2/point/1.35/103.8/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/1.35/lon/103.8/dist/250', cap: 18 },
          { label: 'East Asia', url: 'https://api.adsb.lol/v2/point/35.6/139.7/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/35.6/lon/139.7/dist/250', cap: 20 },
          { label: 'Oceania', url: 'https://api.adsb.lol/v2/point/-33.8/151.2/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/-33.8/lon/151.2/dist/250', cap: 14 },
          { label: 'South America', url: 'https://api.adsb.lol/v2/point/-23.5/-46.6/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/-23.5/lon/-46.6/dist/250', cap: 14 },
          { label: 'Africa', url: 'https://api.adsb.lol/v2/point/-26.2/28.0/250', fallbackUrl: 'https://opendata.adsb.fi/api/v2/lat/-26.2/lon/28.0/dist/250', cap: 14 },
        ];

    const orbitTimestamps = Array.from({ length: 13 }, (_, i) => nowUnix + i * 300).join(',');

    // Resilient per-hub fetch: primary ADSB.lol, fallback OpenData ADSB.fi on 429/failure/empty
    const fetchHubWithFallback = async (hub: { url: string; fallbackUrl: string }) => {
      try {
        const r = await fetch(hub.url, { headers, signal: AbortSignal.timeout(6500) });
        if (r.ok) {
          const json = (await r.json()) as { ac?: unknown[]; aircraft?: unknown[] };
          const list = Array.isArray(json.ac) ? json.ac : Array.isArray(json.aircraft) ? json.aircraft : [];
          if (list.length > 0) return { ac: list, source: 'ADSB.lol Open Network (Live)' };
        }
      } catch {
        // fall through to adsb.fi backup
      }
      try {
        const r2 = await fetch(hub.fallbackUrl, { headers, signal: AbortSignal.timeout(7000) });
        if (r2.ok) {
          const json2 = (await r2.json()) as { ac?: unknown[]; aircraft?: unknown[] };
          const list2 = Array.isArray(json2.ac) ? json2.ac : Array.isArray(json2.aircraft) ? json2.aircraft : [];
          if (list2.length > 0) return { ac: list2, source: 'ADSB.fi OpenData (Live)' };
        }
      } catch {
        // unavailable
      }
      return null;
    };

    // Staggered batches so public ADS-B & TLE rate limits don't return 429
    const fetchAdsbBatched = async () => {
      const batch1 = adsbHubs.slice(0, 6);
      const batch2 = adsbHubs.slice(6);
      const r1 = await Promise.allSettled(batch1.map(fetchHubWithFallback));
      if (batch2.length === 0) return r1;
      const r2 = await Promise.allSettled(batch2.map(fetchHubWithFallback));
      return [...r1, ...r2];
    };

    // Digitraffic Marine AIS requires explicit Accept-Encoding: gzip header
    const digitrafficHeaders = { ...headers, 'Accept-Encoding': 'gzip' };

    // Fire all upstream org feeds concurrently with resilient timeouts
    const [adsbResults, aisLocRes, aisMetaRes, issNowRes, issPathRes, tleSatResults, finRailRes] =
      await Promise.all([
        fetchAdsbBatched(),
        isViewportScan
          ? Promise.resolve({ status: 'skipped' as const })
          : fetch('https://meri.digitraffic.fi/api/ais/v1/locations', {
              headers: digitrafficHeaders,
              signal: AbortSignal.timeout(11000),
            }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        isViewportScan
          ? Promise.resolve({ status: 'skipped' as const })
          : fetch('https://meri.digitraffic.fi/api/ais/v1/vessels', {
              headers: digitrafficHeaders,
              signal: AbortSignal.timeout(11000),
            }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        fetch('https://api.wheretheiss.at/v1/satellites/25544', {
          headers,
          signal: AbortSignal.timeout(6000),
        }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        fetch(
          `https://api.wheretheiss.at/v1/satellites/25544/positions?timestamps=${orbitTimestamps}&units=kilometers`,
          { headers, signal: AbortSignal.timeout(6000) }
        ).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        Promise.allSettled(
          ['SENTINEL', 'LANDSAT', 'NOAA', 'TIANGONG', 'HUBBLE'].map((q) =>
            fetch(`https://tle.ivanstanojevic.me/api/tle/?search=${encodeURIComponent(q)}&page-size=5`, {
              headers,
              signal: AbortSignal.timeout(7000),
            }).then((r) => (r.ok ? r.json() : null))
          )
        ),
        isViewportScan
          ? Promise.resolve({ status: 'skipped' as const })
          : fetch('https://rata.digitraffic.fi/api/v1/train-locations/latest', {
              headers: digitrafficHeaders,
              signal: AbortSignal.timeout(8000),
            }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
      ]);

    // Parse ADSB.lol / ADSB.fi Aircraft
    let liveHubSuccess = 0;
    const freshFlightTracks: LiveTrackRecord[] = [];
    let freshMilCount = 0;
    adsbResults.forEach((res, hubIdx) => {
      if (res.status !== 'fulfilled' || !res.value) return;
      const body = res.value as {
        source?: string;
        ac?: Array<{
          hex?: string;
          flight?: string;
          r?: string;
          t?: string;
          desc?: string;
          lat?: number;
          lon?: number;
          alt_baro?: number | 'ground';
          alt_geom?: number;
          gs?: number;
          track?: number;
          squawk?: string;
          dbFlags?: number;
          seen_pos?: number;
        }>;
      };
      const feedSource = body.source || 'ADSB.lol Open Network (Live)';
      const acList = Array.isArray(body.ac) ? body.ac : [];
      if (acList.length > 0) liveHubSuccess += 1;

      const cap = adsbHubs[hubIdx].cap;
      let added = 0;
      for (const ac of acList) {
        if (added >= cap) break;
        if (typeof ac.lat !== 'number' || typeof ac.lon !== 'number') continue;
        if (ac.alt_baro === 'ground') continue;
        const hex = String(ac.hex || '').trim().toUpperCase();
        if (!hex || seenAircraft.has(hex)) continue;

        const hubLabel = adsbHubs[hubIdx].label;
        const isLadd = hubLabel === 'LADD / Masked';
        const callsign = String(ac.flight || ac.r || hex).trim() || hex;
        const isMil = Boolean((ac.dbFlags ?? 0) & 1) || hubLabel === 'Global Mil';
        const altFt =
          typeof ac.alt_baro === 'number'
            ? ac.alt_baro
            : typeof ac.alt_geom === 'number'
              ? ac.alt_geom
              : 30000;
        const speedKt = typeof ac.gs === 'number' ? Math.round(ac.gs) : 0;
        if (speedKt < 45 && !isMil && !isLadd) continue; // skip parked / taxiing

        const typeUpper = String(ac.t || '').toUpperCase();
        const sq = ac.squawk ? String(ac.squawk).trim() : '';
        const squawkTag =
          sq === '7700'
            ? 'EMERGENCY 7700'
            : sq === '7600'
              ? 'COMMS LOST 7600'
              : sq === '7500'
                ? 'HIJACK 7500'
                : '';

        const milRole = !isMil
          ? isLadd
            ? 'LADD Privacy-Masked'
            : ''
          : /^(E3|E2|E7|A50|KJ)/.test(typeUpper)
            ? 'AEW&C / AWACS'
            : /^(R135|RC135|RQ4|MQ9|MQ1|P8|P3|U2|EP3|E8|Q4|B350)/.test(typeUpper)
              ? 'ISR / Recon / Maritime Patrol'
              : /^(K35|KC10|KC46|KC30|A332|A330|MRTT|IL78)/.test(typeUpper)
                ? 'Aerial Tanker / Refuel'
                : /^(C17|C5|C130|C30J|A400|IL76|AN12|Y20|C2|C27)/.test(typeUpper)
                  ? 'Strategic / Tactical Airlift'
                  : /^(F16|F15|F18|F22|F35|EUFI|RFAL|TORN|SU27|SU30|SU35|MIG29|B52|B1|B2|T38|HAWK)/.test(typeUpper)
                    ? 'Combat / Strike / Trainer'
                    : /^(VC25|C32|C40|GLF|G650|G550|E4|A319|A340|B737)/.test(typeUpper)
                      ? 'State / Command / VIP'
                      : /^(H60|UH60|CH47|CH53|AH64|NH90|S92|EC72|H47|V22)/.test(typeUpper)
                        ? 'Military Rotorcraft'
                        : 'Mil / State Mission';

        const heading = typeof ac.track === 'number' ? Math.round(((ac.track % 360) + 360) % 360) : 0;
        const seenUnix = Math.round(nowUnix - (typeof ac.seen_pos === 'number' ? ac.seen_pos : 0));
        const org = decodeOrgFromCallsign(callsign, isMil) || (isLadd ? 'LADD Privacy-Masked Operator' : undefined);
        const reg = ac.r ? String(ac.r) : undefined;
        const countryLabel = inferCountryFromHexOrCallsign(hex, callsign, reg, hubLabel);

        seenAircraft.add(hex);
        added += 1;
        if (isMil || isLadd) freshMilCount += 1;

        const flightScope = classifyFlightScope({
          originCountry: countryLabel,
          organization: org,
          callsign,
          military: isMil,
          lat: ac.lat,
          lng: ac.lon,
        });

        const tagPrefix = [squawkTag, milRole || (flightScope === 'domestic' ? 'DOMESTIC' : 'INTL')]
          .filter(Boolean)
          .join(' · ');

        freshFlightTracks.push({
          id: `flt-${hex}`,
          callsign,
          type: 'flight',
          lat: Number(ac.lat.toFixed(4)),
          lng: Number(ac.lon.toFixed(4)),
          heading,
          speedKnots: speedKt,
          altitudeMeters: Math.max(0, Math.round(altFt * 0.3048)),
          originCountry: countryLabel,
          organization: org,
          registration: reg,
          aircraftOrVesselType: ac.t ? String(ac.t) : ac.desc ? String(ac.desc) : undefined,
          squawk: sq || undefined,
          military: isMil || isLadd,
          scope: flightScope,
          routeLabel: `${tagPrefix} · ${ac.t || 'Aircraft'} · FL${Math.round(altFt / 100)} (${countryLabel})`,
          etaUtc: new Date((seenUnix + 3600) * 1000).toISOString(),
          lastContactUtc: new Date(seenUnix * 1000).toISOString(),
          source: isLadd ? 'ADSB.lol LADD Public Feed (Privacy-Masked)' : feedSource,
          verifiedLive: true,
          status: squawkTag
            ? squawkTag
            : isLadd
              ? 'LADD Masked Live'
              : isMil
                ? milRole || 'Mil/Gov Live'
                : flightScope === 'domestic'
                  ? 'Domestic Live'
                  : 'International Live',
          path: projectForward(ac.lat, ac.lon, heading, speedKt, seenUnix, [15, 30, 45, 60]),
        });
      }
    });
    if (freshFlightTracks.length > 0) {
      tracks.push(...freshFlightTracks);
      orgCounts.flights = freshFlightTracks.length;
      orgCounts.militaryFlights = freshMilCount;
      orgCounts.domesticFlights = freshFlightTracks.filter((f) => f.scope === 'domestic').length;
      orgCounts.internationalFlights = freshFlightTracks.filter((f) => f.scope === 'international').length;
      if (!isViewportScan) {
        domainCache.flights = { ts: Date.now(), tracks: freshFlightTracks, milCount: freshMilCount };
      }
      feedStatus.flights = `live (${orgCounts.flights} ac / ${liveHubSuccess} regions)`;
    } else if (!isViewportScan && domainCache.flights && Date.now() - domainCache.flights.ts < 20 * 60_000) {
      tracks.push(...domainCache.flights.tracks);
      orgCounts.flights = domainCache.flights.tracks.length;
      orgCounts.militaryFlights = domainCache.flights.milCount ?? 0;
      orgCounts.domesticFlights = domainCache.flights.tracks.filter((f) => f.scope === 'domestic').length;
      orgCounts.internationalFlights = domainCache.flights.tracks.filter((f) => f.scope === 'international').length;
      const ageMin = Math.max(1, Math.round((Date.now() - domainCache.flights.ts) / 60_000));
      feedStatus.flights = `live cached (${orgCounts.flights} ac · ${ageMin}m ago)`;
    } else {
      feedStatus.flights = 'unavailable';
    }

    // Parse Digitraffic Marine AIS Vessels (joined with registry metadata + stale-while-error cache)
    const freshVesselTracks: LiveTrackRecord[] = [];
    if (aisLocRes.status === 'ok') {
      try {
        const metaMap = new Map<
          number,
          { name?: string; imo?: number; callSign?: string; destination?: string; draught?: number; shipType?: number }
        >();
        if (aisMetaRes.status === 'ok' && Array.isArray(aisMetaRes.json)) {
          for (const m of aisMetaRes.json as Array<Record<string, unknown>>) {
            const mmsi = Number(m.mmsi);
            if (Number.isFinite(mmsi)) {
              metaMap.set(mmsi, {
                name: typeof m.name === 'string' ? m.name.trim() : undefined,
                imo: typeof m.imo === 'number' ? m.imo : undefined,
                callSign: typeof m.callSign === 'string' ? m.callSign.trim() : undefined,
                destination: typeof m.destination === 'string' ? m.destination.trim() : undefined,
                draught: typeof m.draught === 'number' ? m.draught : undefined,
                shipType: typeof m.shipType === 'number' ? m.shipType : undefined,
              });
            }
          }
        }

        const features = Array.isArray((aisLocRes.json as { features?: unknown[] }).features)
          ? ((aisLocRes.json as { features: Array<Record<string, unknown>> }).features)
          : [];

        const candidates = features
          .filter((f) => {
            const geom = f.geometry as { coordinates?: number[] } | undefined;
            return geom?.coordinates && geom.coordinates.length >= 2;
          })
          .slice(0, 50);

        for (const f of candidates) {
          const geom = f.geometry as { coordinates: number[] };
          const props = (f.properties || {}) as Record<string, unknown>;
          const mmsi = Number(f.mmsi ?? props.mmsi);
          if (!Number.isFinite(mmsi)) continue;

          const meta = metaMap.get(mmsi);
          const name = meta?.name || meta?.callSign || `VESSEL-${mmsi}`;
          const sog = Number(props.sog ?? 12);
          const cog = Number(props.cog ?? 0);
          const lng = Number(geom.coordinates[0]);
          const lat = Number(geom.coordinates[1]);
          const heading = Number.isFinite(cog) ? Math.round(((cog % 360) + 360) % 360) : 0;
          const tsUnix = typeof props.timestampExternal === 'number' ? Math.round(props.timestampExternal / 1000) : nowUnix;
          const dest = meta?.destination || 'Baltic / North Sea Corridor';

          freshVesselTracks.push({
            id: `ves-${mmsi}`,
            callsign: name,
            type: 'vessel',
            lat: Number(lat.toFixed(4)),
            lng: Number(lng.toFixed(4)),
            heading,
            speedKnots: sog,
            altitudeMeters: 0,
            originCountry: 'Finland · Nordic / Baltic AIS',
            organization: 'Digitraffic Marine AIS (Fintraffic)',
            mmsi: String(mmsi),
            imo: meta?.imo ? String(meta.imo) : undefined,
            aircraftOrVesselType: typeof meta?.shipType === 'number' ? SHIP_TYPE_LABEL(meta.shipType) : 'Commercial Vessel',
            destination: dest,
            routeLabel: `AIS Live · ${dest} · ${typeof meta?.shipType === 'number' ? SHIP_TYPE_LABEL(meta.shipType) : 'Vessel'}`,
            etaUtc: new Date((tsUnix + 14400) * 1000).toISOString(),
            lastContactUtc: new Date(tsUnix * 1000).toISOString(),
            source: 'Digitraffic Fintraffic Marine AIS (Live)',
            verifiedLive: true,
            status: 'AIS Underway',
            path: projectForward(lat, lng, heading, sog, tsUnix, [30, 60, 120, 180]),
          });
        }
      } catch {
        // handled below by cache fallback
      }
    }
    if (freshVesselTracks.length > 0) {
      tracks.push(...freshVesselTracks);
      orgCounts.vessels = freshVesselTracks.length;
      domainCache.vessels = { ts: Date.now(), tracks: freshVesselTracks };
      feedStatus.vessels = `live (${orgCounts.vessels} AIS ships)`;
    } else if (aisLocRes.status === 'skipped') {
      if (domainCache.vessels) {
        orgCounts.vessels = domainCache.vessels.tracks.length;
      }
      feedStatus.vessels = 'viewport_mode';
    } else if (domainCache.vessels && Date.now() - domainCache.vessels.ts < 20 * 60_000) {
      tracks.push(...domainCache.vessels.tracks);
      orgCounts.vessels = domainCache.vessels.tracks.length;
      const ageMin = Math.max(1, Math.round((Date.now() - domainCache.vessels.ts) / 60_000));
      feedStatus.vessels = `live cached (${orgCounts.vessels} ships · ${ageMin}m ago)`;
    } else {
      feedStatus.vessels = 'unavailable';
    }

    // Parse Exact ISS (NORAD 25544)
    const seenSatIds = new Set<number>();
    const freshSatTracks: LiveTrackRecord[] = [];
    if (issNowRes.status === 'ok' && issNowRes.json) {
      try {
        const iss = issNowRes.json as {
          latitude?: number;
          longitude?: number;
          altitude?: number;
          velocity?: number;
          visibility?: string;
          timestamp?: number;
        };
        let path: LiveTrackPoint[] = [];
        if (issPathRes.status === 'ok' && Array.isArray(issPathRes.json)) {
          path = (issPathRes.json as Array<Record<string, unknown>>)
            .filter((p) => typeof p.latitude === 'number' && typeof p.longitude === 'number')
            .map((p, idx) => ({
              lat: Number((p.latitude as number).toFixed(4)),
              lng: Number((p.longitude as number).toFixed(4)),
              timestamp: new Date(((p.timestamp || nowUnix) as number) * 1000).toISOString(),
              label: idx === 0 ? 'Live Fix' : `+${idx * 5}m`,
            }));
        }
        if (typeof iss.latitude === 'number' && typeof iss.longitude === 'number') {
          let heading = 51;
          if (path.length >= 2) {
            const dLon = ((path[1].lng - path[0].lng) * Math.PI) / 180;
            const lat1 = (path[0].lat * Math.PI) / 180;
            const lat2 = (path[1].lat * Math.PI) / 180;
            const y = Math.sin(dLon) * Math.cos(lat2);
            const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
            heading = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
          }
          seenSatIds.add(25544);
          freshSatTracks.push({
            id: 'sat-iss-25544',
            callsign: 'ISS (ZARYA · 25544)',
            type: 'satellite',
            lat: Number(iss.latitude.toFixed(4)),
            lng: Number(iss.longitude.toFixed(4)),
            heading,
            speedKnots: Math.round((iss.velocity || 27600) * 0.539957),
            altitudeMeters: Math.round((iss.altitude || 420) * 1000),
            originCountry: 'International (LEO)',
            organization: 'NASA / Roscosmos / ESA / JAXA / CSA',
            aircraftOrVesselType: 'Crewed Orbital Station',
            routeLabel: `LEO Orbit · ${iss.visibility || 'sunlit'} · 92.9 min period`,
            etaUtc: new Date((nowUnix + 5574) * 1000).toISOString(),
            lastContactUtc: new Date(((iss.timestamp || nowUnix) as number) * 1000).toISOString(),
            source: 'WhereTheISS / NORAD 25544 (Live)',
            verifiedLive: true,
            status: 'Live Orbital Lock',
            path,
          });
        }
      } catch {
        // continue to TLE sats
      }
    }

    // Parse NASA/NORAD TLE Satellites (Sentinel, Landsat, NOAA, Tiangong, Hubble)
    const inferSatAgency = (name: string): string => {
      const up = name.toUpperCase();
      if (up.includes('SENTINEL')) return 'ESA / Copernicus EU';
      if (up.includes('LANDSAT')) return 'NASA / USGS';
      if (up.includes('NOAA')) return 'NOAA (US)';
      if (up.includes('TIANGONG') || up.includes('CSS')) return 'CNSA (China)';
      if (up.includes('HUBBLE') || up.includes('HST')) return 'NASA / ESA';
      if (up.includes('ISS') || up.includes('ZARYA')) return 'NASA / Roscosmos / ESA';
      return 'NORAD Space Catalog';
    };

    for (const res of tleSatResults) {
      if (res.status !== 'fulfilled' || !res.value) continue;
      const members = Array.isArray((res.value as { member?: unknown[] }).member)
        ? ((res.value as { member: TleRecord[] }).member)
        : [];
      for (const m of members) {
        if (!m?.satelliteId || seenSatIds.has(m.satelliteId)) continue;
        if (freshSatTracks.length >= 22) break;
        const prop = computeOrbitalTrack(m, nowUnix, 300, 11);
        if (!prop) continue;
        seenSatIds.add(m.satelliteId);
        const agency = inferSatAgency(m.name);
        freshSatTracks.push({
          id: `sat-${m.satelliteId}`,
          callsign: `${m.name.trim()} (${m.satelliteId})`,
          type: 'satellite',
          lat: prop.state.lat,
          lng: prop.state.lng,
          heading: prop.state.headingDeg,
          speedKnots: Math.round(prop.state.speedKmS * 1943.84),
          altitudeMeters: Math.round(prop.state.altitudeKm * 1000),
          originCountry: agency,
          organization: agency,
          aircraftOrVesselType: 'Earth Obs / Science Satellite',
          routeLabel: `Live TLE Propagated · ${prop.state.altitudeKm} km alt · ${prop.state.speedKmS} km/s`,
          etaUtc: new Date((nowUnix + 5400) * 1000).toISOString(),
          lastContactUtc: new Date(nowUnix * 1000).toISOString(),
          source: 'NASA/NORAD TLE (Live Propagated)',
          verifiedLive: true,
          status: 'Orbital Track Live',
          path: prop.path,
        });
      }
    }

    // CelesTrak 3-line TLE backup if tle.ivanstanojevic.me throttled or returned too few satellites
    if (freshSatTracks.length < 6) {
      try {
        const ctGroups = ['stations', 'resource'];
        const ctRes = await Promise.allSettled(
          ctGroups.map((grp) =>
            fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${grp}&FORMAT=tle`, {
              headers,
              signal: AbortSignal.timeout(6500),
            }).then((r) => (r.ok ? r.text() : ''))
          )
        );
        for (const r of ctRes) {
          if (r.status !== 'fulfilled' || !r.value) continue;
          const lines = r.value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          for (let i = 0; i + 2 < lines.length && freshSatTracks.length < 22; i += 3) {
            const name = lines[i];
            const l1 = lines[i + 1];
            const l2 = lines[i + 2];
            if (!l1.startsWith('1 ') || !l2.startsWith('2 ')) continue;
            const satId = Number.parseInt(l1.slice(2, 7).trim(), 10);
            if (!Number.isFinite(satId) || seenSatIds.has(satId)) continue;
            const prop = computeOrbitalTrack({ satelliteId: satId, name, line1: l1, line2: l2 }, nowUnix, 300, 11);
            if (!prop) continue;
            seenSatIds.add(satId);
            const agency = inferSatAgency(name);
            freshSatTracks.push({
              id: `sat-${satId}`,
              callsign: `${name} (${satId})`,
              type: 'satellite',
              lat: prop.state.lat,
              lng: prop.state.lng,
              heading: prop.state.headingDeg,
              speedKnots: Math.round(prop.state.speedKmS * 1943.84),
              altitudeMeters: Math.round(prop.state.altitudeKm * 1000),
              originCountry: agency,
              organization: agency,
              aircraftOrVesselType: 'Earth Obs / Orbital Platform',
              routeLabel: `CelesTrak TLE Propagated · ${prop.state.altitudeKm} km alt · ${prop.state.speedKmS} km/s`,
              etaUtc: new Date((nowUnix + 5400) * 1000).toISOString(),
              lastContactUtc: new Date(nowUnix * 1000).toISOString(),
              source: 'CelesTrak / NORAD GP (Live)',
              verifiedLive: true,
              status: 'Orbital Track Live',
              path: prop.path,
            });
          }
        }
      } catch {
        // fallback cache handled below
      }
    }

    if (freshSatTracks.length > 0) {
      tracks.push(...freshSatTracks);
      orgCounts.satellites = freshSatTracks.length;
      domainCache.satellites = { ts: Date.now(), tracks: freshSatTracks };
      feedStatus.satellites = `live (${orgCounts.satellites} satellites)`;
    } else if (domainCache.satellites && Date.now() - domainCache.satellites.ts < 20 * 60_000) {
      tracks.push(...domainCache.satellites.tracks);
      orgCounts.satellites = domainCache.satellites.tracks.length;
      const ageMin = Math.max(1, Math.round((Date.now() - domainCache.satellites.ts) / 60_000));
      feedStatus.satellites = `live cached (${orgCounts.satellites} sats · ${ageMin}m ago)`;
    } else {
      feedStatus.satellites = 'unavailable';
    }

    // Global Strategic Maritime Chokepoint & Unclassified Submarine Reference Corridors
    const refTime = new Date().toISOString();
    const refTracks: LiveTrackRecord[] = [
      {
        id: 'ref-gibraltar',
        callsign: 'GIBRALTAR STRAIT CHOKEPOINT',
        type: 'vessel',
        lat: 35.9606,
        lng: -5.3596,
        heading: 85,
        speedKnots: 14,
        altitudeMeters: 0,
        originCountry: 'International Waters',
        organization: 'Strategic Maritime Transit Corridor',
        routeLabel: 'Atlantic -> Mediterranean Gateway (Ref Lane)',
        etaUtc: new Date((nowUnix + 7200) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Meridian Reference Corridor',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 35.95, lng: -5.6, timestamp: refTime },
          { lat: 35.96, lng: -5.36, timestamp: refTime },
          { lat: 36.0, lng: -5.1, timestamp: refTime },
        ],
      },
      {
        id: 'ref-malacca',
        callsign: 'MALACCA STRAIT CHOKEPOINT',
        type: 'vessel',
        lat: 1.432,
        lng: 103.342,
        heading: 120,
        speedKnots: 16,
        altitudeMeters: 0,
        originCountry: 'International Waters',
        organization: 'Indo-Pacific Container Corridor',
        routeLabel: 'Indian Ocean -> South China Sea (Ref Lane)',
        etaUtc: new Date((nowUnix + 7200) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Meridian Reference Corridor',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 1.2, lng: 103.0, timestamp: refTime },
          { lat: 1.43, lng: 103.34, timestamp: refTime },
          { lat: 1.6, lng: 103.7, timestamp: refTime },
        ],
      },
      {
        id: 'ref-hormuz',
        callsign: 'STRAIT OF HORMUZ',
        type: 'vessel',
        lat: 26.5667,
        lng: 56.25,
        heading: 45,
        speedKnots: 12,
        altitudeMeters: 0,
        originCountry: 'Persian Gulf',
        organization: 'Energy Transit Chokepoint',
        routeLabel: 'Arabian Gulf Crude Export Lane (Ref Lane)',
        etaUtc: new Date((nowUnix + 7200) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Meridian Reference Corridor',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 26.3, lng: 56.0, timestamp: refTime },
          { lat: 26.56, lng: 56.25, timestamp: refTime },
          { lat: 26.8, lng: 56.5, timestamp: refTime },
        ],
      },
      {
        id: 'ref-suez',
        callsign: 'SUEZ CANAL TRANSIT',
        type: 'vessel',
        lat: 30.5852,
        lng: 32.326,
        heading: 350,
        speedKnots: 9,
        altitudeMeters: 0,
        originCountry: 'Egypt',
        organization: 'Red Sea / Mediterranean Canal Link',
        routeLabel: 'Port Said -> Suez Convoy Lane (Ref Lane)',
        etaUtc: new Date((nowUnix + 7200) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Meridian Reference Corridor',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 30.0, lng: 32.5, timestamp: refTime },
          { lat: 30.58, lng: 32.32, timestamp: refTime },
          { lat: 31.2, lng: 32.3, timestamp: refTime },
        ],
      },
      {
        id: 'ref-bab',
        callsign: 'BAB EL-MANDEB',
        type: 'vessel',
        lat: 12.5833,
        lng: 43.3333,
        heading: 330,
        speedKnots: 15,
        altitudeMeters: 0,
        originCountry: 'Red Sea Gateway',
        organization: 'Southern Red Sea Chokepoint',
        routeLabel: 'Gulf of Aden -> Red Sea Corridor (Ref Lane)',
        etaUtc: new Date((nowUnix + 7200) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Meridian Reference Corridor',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 12.3, lng: 43.5, timestamp: refTime },
          { lat: 12.58, lng: 43.33, timestamp: refTime },
          { lat: 12.9, lng: 43.1, timestamp: refTime },
        ],
      },
      {
        id: 'sub-north-atlantic',
        callsign: 'GIUK GAP PATROL ZONE (UNCLASSIFIED REF)',
        type: 'submarine',
        lat: 52.5,
        lng: -25.2,
        heading: 190,
        speedKnots: 22,
        altitudeMeters: -250,
        originCountry: 'North Atlantic (Allied)',
        organization: 'Unclassified Strategic Subsurface Reference',
        routeLabel: 'GIUK Gap Subsurface Transit (Public OSINT Reference — Not Live)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Unclassified OSINT Ref',
        path: [
          { lat: 55.0, lng: -24.0, timestamp: refTime },
          { lat: 52.5, lng: -25.2, timestamp: refTime },
          { lat: 50.0, lng: -27.0, timestamp: refTime },
        ],
      },
      {
        id: 'sub-faslane-uk',
        callsign: 'HMNB CLYDE / FASLANE APPROACH (REF)',
        type: 'submarine',
        lat: 55.82,
        lng: -5.18,
        heading: 225,
        speedKnots: 12,
        altitudeMeters: -120,
        originCountry: 'United Kingdom',
        organization: 'Publicly Documented Naval Base Approach',
        routeLabel: 'Firth of Clyde -> North Atlantic (Unclassified Ref)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Public Base Approach Ref',
        path: [
          { lat: 56.07, lng: -4.82, timestamp: refTime },
          { lat: 55.82, lng: -5.18, timestamp: refTime },
          { lat: 55.45, lng: -6.1, timestamp: refTime },
        ],
      },
      {
        id: 'sub-norfolk-us',
        callsign: 'NORFOLK / KINGS BAY TRANSIT (REF)',
        type: 'submarine',
        lat: 34.4,
        lng: -74.6,
        heading: 95,
        speedKnots: 18,
        altitudeMeters: -220,
        originCountry: 'United States',
        organization: 'Publicly Documented Western Atlantic Corridor',
        routeLabel: 'US East Coast -> Open Atlantic (Unclassified Ref)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Public Base Approach Ref',
        path: [
          { lat: 36.95, lng: -76.33, timestamp: refTime },
          { lat: 34.4, lng: -74.6, timestamp: refTime },
          { lat: 33.8, lng: -71.5, timestamp: refTime },
        ],
      },
      {
        id: 'sub-guam-indopac',
        callsign: 'PHILIPPINE SEA / GUAM APPROACH (REF)',
        type: 'submarine',
        lat: 13.45,
        lng: 142.8,
        heading: 265,
        speedKnots: 20,
        altitudeMeters: -280,
        originCountry: 'Indo-Pacific (Public Ref)',
        organization: 'Publicly Documented Western Pacific Naval Hub',
        routeLabel: 'Apra Harbor / Guam -> Philippine Sea (Unclassified Ref)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Public Base Approach Ref',
        path: [
          { lat: 13.44, lng: 144.65, timestamp: refTime },
          { lat: 13.45, lng: 142.8, timestamp: refTime },
          { lat: 13.2, lng: 140.4, timestamp: refTime },
        ],
      },
      {
        id: 'sub-karwar-in',
        callsign: 'INS KADAMBA / ARABIAN SEA APPROACH (REF)',
        type: 'submarine',
        lat: 14.55,
        lng: 72.9,
        heading: 255,
        speedKnots: 15,
        altitudeMeters: -180,
        originCountry: 'India',
        organization: 'Publicly Documented Western Naval Command Base',
        routeLabel: 'Karwar Base -> Arabian Sea (Unclassified Ref)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Public Base Approach Ref',
        path: [
          { lat: 14.79, lng: 74.12, timestamp: refTime },
          { lat: 14.55, lng: 72.9, timestamp: refTime },
          { lat: 14.1, lng: 71.2, timestamp: refTime },
        ],
      },
      {
        id: 'sub-med-ionian',
        callsign: 'IONIAN / EAST MED STRATEGIC TRANSIT (REF)',
        type: 'submarine',
        lat: 36.2,
        lng: 19.4,
        heading: 105,
        speedKnots: 16,
        altitudeMeters: -240,
        originCountry: 'Mediterranean Sea',
        organization: 'Unclassified Deep-Water Transit Reference',
        routeLabel: 'Sicily Strait -> Eastern Mediterranean (Unclassified Ref)',
        etaUtc: new Date((nowUnix + 14400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Public OSINT Reference',
        verifiedLive: false,
        status: 'Unclassified OSINT Ref',
        path: [
          { lat: 36.8, lng: 16.5, timestamp: refTime },
          { lat: 36.2, lng: 19.4, timestamp: refTime },
          { lat: 35.6, lng: 22.8, timestamp: refTime },
        ],
      },
    ];

    tracks.push(...refTracks);
    orgCounts.referenceCorridors = refTracks.length;
    feedStatus.referenceCorridors = 'reference lanes active';

    // Parse Live GPS Trains (Fintraffic Digitraffic Finland Rail) + Global Domestic & International Rail Corridors
    const freshLiveTrains: LiveTrackRecord[] = [];
    if (finRailRes.status === 'ok' && Array.isArray(finRailRes.json)) {
      try {
        const rawTrains = finRailRes.json as Array<{
          trainNumber?: number;
          departureDate?: string;
          timestamp?: string;
          speed?: number;
          location?: { coordinates?: number[] };
        }>;
        const movingTrains = rawTrains
          .filter((t) => Array.isArray(t.location?.coordinates) && t.location!.coordinates!.length >= 2)
          .sort((a, b) => (b.speed ?? 0) - (a.speed ?? 0))
          .slice(0, 24);
        for (const t of movingTrains) {
          const num = t.trainNumber;
          if (!num) continue;
          const lng = Number(t.location!.coordinates![0]);
          const lat = Number(t.location!.coordinates![1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
          const speedKmh = Math.max(0, Math.round(Number(t.speed ?? 0)));
          const speedKt = Math.round(speedKmh / 1.852);
          const pingIso = t.timestamp || refTime;
          freshLiveTrains.push({
            id: `trn-fi-${num}`,
            callsign: `VR-${num}`,
            type: 'train',
            lat: Number(lat.toFixed(4)),
            lng: Number(lng.toFixed(4)),
            heading: 0,
            speedKnots: speedKt,
            altitudeMeters: 0,
            originCountry: 'Finland · Nordic Rail',
            organization: 'VR Group (Fintraffic Rail GPS)',
            aircraftOrVesselType: speedKmh >= 160 ? 'Pendolino / IC High-Speed' : 'InterCity / Regional Rail',
            scope: 'domestic',
            routeLabel: `Live GPS Rail · ${speedKmh} km/h · Finland National Network`,
            etaUtc: new Date((nowUnix + 3600) * 1000).toISOString(),
            lastContactUtc: pingIso,
            source: 'Fintraffic Digitraffic Rail API (Live GPS)',
            verifiedLive: true,
            status: speedKmh > 5 ? 'GPS Underway' : 'Station Halt',
            path: [{ lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)), timestamp: pingIso, label: 'Live GPS' }],
          });
        }
      } catch {
        // handled below
      }
    }

    const globalCorridorTrains: LiveTrackRecord[] = GLOBAL_RAIL_CORRIDORS.map((corridor) => {
      const pos = interpolateCorridorPosition(corridor, nowUnix);
      const speedKt = Math.round(corridor.speedKmh / 1.852);
      return {
        id: `trn-${corridor.id}`,
        callsign: `${corridor.trainCode}`,
        type: 'train',
        lat: pos.lat,
        lng: pos.lng,
        heading: pos.heading,
        speedKnots: speedKt,
        altitudeMeters: 0,
        originCountry: corridor.countries.join(' / '),
        organization: corridor.operator,
        aircraftOrVesselType: `${corridor.category}${corridor.electrified ? ' · Electric' : ''}${corridor.gauge ? ` · ${corridor.gauge}` : ''}`,
        origin: pos.fromStation,
        destination: pos.toStation,
        scope: corridor.scope,
        routeLabel: `${corridor.scope === 'international' ? 'INTL RAIL' : 'DOMESTIC RAIL'} · ${corridor.name} (${corridor.speedKmh} km/h)`,
        etaUtc: new Date((nowUnix + 5400) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Global Rail Corridor Catalog (OpenRailwayMap aligned)',
        verifiedLive: false,
        status: corridor.scope === 'international' ? 'Intl Corridor' : 'Domestic Corridor',
        path: corridor.waypoints.map((w) => ({
          lat: w.lat,
          lng: w.lng,
          timestamp: refTime,
          label: w.station,
        })),
      };
    });

    if (!isViewportScan) {
      const liveSet =
        freshLiveTrains.length > 0
          ? freshLiveTrains
          : domainCache.trains && Date.now() - domainCache.trains.ts < 20 * 60_000
            ? domainCache.trains.tracks
            : [];
      if (freshLiveTrains.length > 0) {
        domainCache.trains = { ts: Date.now(), tracks: freshLiveTrains };
      }
      const allTrains = [...liveSet, ...globalCorridorTrains];
      tracks.push(...allTrains);
      orgCounts.trains = allTrains.length;
      orgCounts.domesticTrains = allTrains.filter((tr) => tr.scope === 'domestic').length;
      orgCounts.internationalTrains = allTrains.filter((tr) => tr.scope === 'international').length;
      feedStatus.trains =
        liveSet.length > 0
          ? `live (${liveSet.length} GPS + ${globalCorridorTrains.length} corridors)`
          : `corridors (${globalCorridorTrains.length} global routes)`;
    } else {
      tracks.push(...globalCorridorTrains);
      orgCounts.trains = globalCorridorTrains.length;
      orgCounts.domesticTrains = globalCorridorTrains.filter((tr) => tr.scope === 'domestic').length;
      orgCounts.internationalTrains = globalCorridorTrains.filter((tr) => tr.scope === 'international').length;
      feedStatus.trains = `corridors (${globalCorridorTrains.length} global routes)`;
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      viewportScan: isViewportScan,
      counts: orgCounts,
      feedStatus,
      note: 'Aircraft (ADSB.lol / ADSB.fi live with domestic/international classification), Vessels (Fintraffic Digitraffic Marine AIS), Satellites (WhereTheISS NORAD 25544 + NASA/NORAD TLE), and Trains (Fintraffic live GPS rail + global domestic/international rail corridors aligned with OpenRailwayMap tiles).',
      tracks,
    };

    if (!isViewportScan && (freshFlightTracks.length > 0 || freshVesselTracks.length > 0 || freshSatTracks.length > 0 || freshLiveTrains.length > 0)) {
      g[globalCacheKey] = { ts: Date.now(), data: payload };
    }

    return { status: 200, data: payload };
  }

  // Live Global Hazards Overlay Feed: USGS M2.5+ Earthquakes + RainViewer Precipitation Radar
  if (method === 'GET' && pathname === '/api/live/hazards') {
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };
    const [eqRes, rvRes] = await Promise.allSettled([
      fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', {
        headers,
        signal: AbortSignal.timeout(5500),
      }).then((r) => (r.ok ? r.json() : null)),
      fetch('https://api.rainviewer.com/public/weather-maps.json', {
        headers,
        signal: AbortSignal.timeout(4500),
      }).then((r) => (r.ok ? r.json() : null)),
    ]);

    const earthquakes: Array<{
      id: string;
      title: string;
      mag: number;
      lat: number;
      lng: number;
      depthKm: number;
      timeUtc: string;
      url?: string;
    }> = [];

    if (eqRes.status === 'fulfilled' && eqRes.value) {
      const features = Array.isArray((eqRes.value as { features?: unknown[] }).features)
        ? ((eqRes.value as { features: Array<Record<string, unknown>> }).features)
        : [];
      for (const f of features.slice(0, 60)) {
        const geom = f.geometry as { coordinates?: number[] } | undefined;
        const props = f.properties as { title?: string; mag?: number; time?: number; url?: string } | undefined;
        if (!geom?.coordinates || geom.coordinates.length < 2) continue;
        earthquakes.push({
          id: String(f.id || Math.random()),
          title: String(props?.title || 'Seismic Event'),
          mag: Number(props?.mag ?? 0),
          lng: Number(geom.coordinates[0]),
          lat: Number(geom.coordinates[1]),
          depthKm: Number(geom.coordinates[2] ?? 0),
          timeUtc: new Date(Number(props?.time ?? Date.now())).toISOString(),
          url: typeof props?.url === 'string' ? props.url : undefined,
        });
      }
    }

    let radarTileTemplate: string | null = null;
    let radarTimeUtc: string | null = null;
    if (rvRes.status === 'fulfilled' && rvRes.value) {
      const rv = rvRes.value as {
        host?: string;
        radar?: { past?: Array<{ path?: string; time?: number }> };
      };
      const past = rv.radar?.past;
      const latest = Array.isArray(past) && past.length > 0 ? past[past.length - 1] : null;
      if (rv.host && latest?.path) {
        radarTileTemplate = `${rv.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`;
        radarTimeUtc = latest.time ? new Date(latest.time * 1000).toISOString() : null;
      }
    }

    return {
      status: 200,
      data: {
        fetchedAt: new Date().toISOString(),
        earthquakes,
        radarTileTemplate,
        radarTimeUtc,
      },
    };
  }

  // Live Aircraft Registry, Route & Airport Lookup (HexDB open aviation DB) + Vessel/Sat Metadata
  if (method === 'GET' && pathname === '/api/live/asset-details') {
    const rawHex = (query.hex || '').replace(/^flt-/i, '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    const rawCallsign = (query.callsign || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const assetType = (query.type || 'flight').toLowerCase() as 'flight' | 'vessel' | 'satellite' | 'submarine' | 'train';
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };

    const crewPrivacyNotice =
      assetType === 'vessel'
        ? 'Individual captain/master and crew names are not publicly broadcast over AIS for maritime privacy and security. Typical bridge/engine crew roles and operator home-port context are available via the Operator & Port Brief.'
        : assetType === 'satellite'
          ? 'Orbital telemetry and ground station tracking are managed autonomously by space agency flight control centers.'
          : assetType === 'train'
            ? 'Train driver and onboard crew personal names are not broadcast over public railway telemetry. Live GPS positions come from Fintraffic Digitraffic Rail where available, and global trunk corridors align with OpenRailwayMap infrastructure tiles.'
            : 'Individual pilot and cabin crew names are not publicly broadcast over ADS-B transponders for aviation security and privacy compliance. Standard flight crew operational roles are detailed in the AI Crew & Hangar Dossier.';

    if (assetType === 'flight' && (rawHex.length >= 4 || rawCallsign.length >= 3)) {
      const [rtJson, acJson] = await Promise.all([
        rawCallsign.length >= 3
          ? fetch(`https://hexdb.io/api/v1/route/icao/${encodeURIComponent(rawCallsign)}`, {
              headers,
              signal: AbortSignal.timeout(4500),
            }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        rawHex.length >= 4
          ? fetch(`https://hexdb.io/api/v1/aircraft/${encodeURIComponent(rawHex)}`, {
              headers,
              signal: AbortSignal.timeout(4500),
            }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
      ]);

      const rt = rtJson as { route?: string } | null;
      const ac = acJson as {
        Registration?: string;
        RegisteredOwners?: string;
        Type?: string;
        Manufacturer?: string;
        OperatorFlagCode?: string;
      } | null;

      let origin: { icao: string; iata?: string; name: string } | undefined;
      let destination: { icao: string; iata?: string; name: string } | undefined;

      const lookupAirportMini = async (icao: string) => {
        if (!icao || icao.length < 3) return null;
        try {
          const r = await fetch(`https://hexdb.io/api/v1/airport/icao/${encodeURIComponent(icao)}`, {
            headers,
            signal: AbortSignal.timeout(3500),
          });
          if (!r.ok) return { icao, name: icao };
          const a = (await r.json()) as { icao?: string; iata?: string; airport?: string };
          return {
            icao: a.icao || icao,
            iata: a.iata || undefined,
            name: a.airport || icao,
          };
        } catch {
          return { icao, name: icao };
        }
      };

      if (rt?.route && typeof rt.route === 'string') {
        const parts = rt.route.trim().toUpperCase().split('-').filter(Boolean);
        if (parts.length >= 2) {
          const [origA, destA] = await Promise.all([
            lookupAirportMini(parts[0]),
            lookupAirportMini(parts[parts.length - 1]),
          ]);
          if (origA) origin = origA;
          if (destA) destination = destA;
        }
      }

      return {
        status: 200,
        data: {
          id: query.id || rawHex || rawCallsign,
          callsign: rawCallsign || query.callsign || 'Unknown',
          type: 'flight',
          registry: {
            registration: ac?.Registration || query.reg || undefined,
            registeredOwner: ac?.RegisteredOwners || query.org || undefined,
            manufacturer: ac?.Manufacturer || undefined,
            model: ac?.Type || query.shipType || undefined,
            operatorFlagCode: ac?.OperatorFlagCode || undefined,
            source: ac ? 'HexDB Open Aircraft Registry (Live)' : 'ADSB.lol Transponder Feed',
          },
          route: {
            raw: rt?.route || undefined,
            origin,
            destination,
            destinationLabel: destination
              ? `${destination.name}${destination.iata ? ` (${destination.iata})` : ''}`
              : undefined,
            source: rt?.route ? 'HexDB Flight Route DB (Live)' : 'No filed route in public HexDB',
          },
          crewPrivacyNotice,
          fetchedAt: new Date().toISOString(),
        },
      };
    }

    return {
      status: 200,
      data: {
        id: query.id || rawCallsign || 'asset',
        callsign: rawCallsign || query.callsign || 'Unknown',
        type: assetType,
        registry: {
          registration: query.reg || undefined,
          mmsi: query.mmsi || undefined,
          imo: query.imo || undefined,
          shipType: query.shipType || undefined,
          registeredOwner: query.org || undefined,
          source:
            assetType === 'vessel'
              ? 'Fintraffic Digitraffic AIS Registry (Live)'
              : 'NASA/NORAD Orbital Catalog',
        },
        route: {
          destinationLabel: query.dest || undefined,
          source: assetType === 'vessel' ? 'AIS Broadcast Destination' : 'Orbital Ephemeris',
        },
        crewPrivacyNotice,
        fetchedAt: new Date().toISOString(),
      },
    };
  }

  // AI Natural-Language Country / Depart / Landing Telemetry Search & Autofill
  if (method === 'POST' && pathname === '/api/ai/telemetry-search') {
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 400) : '';
    if (!prompt || prompt.length < 2) {
      return {
        status: 400,
        data: { error: 'Enter a country, airport, departure/landing route, or tracking query.' },
      };
    }

    const result = await runStructuredAi(
      apiKey || null,
      'Fast aviation, rail, maritime, and geospatial telemetry filter parser. Respond concisely with real-world decimal coordinates and empty strings for omitted fields.',
      `User telemetry search query: "${prompt}"
Extract:
- country (country name if mentioned or implied, e.g. "India", "United Kingdom", "United States")
- departure (departure airport ICAO/IATA, city, or port if mentioned, e.g. "DEL", "JFK", "LHR", "Rotterdam")
- landing (landing/destination airport ICAO/IATA, city, or port if mentioned, e.g. "DXB", "CDG", "Helsinki")
- keyword (airline/callsign/train/vessel/satellite keyword if mentioned, e.g. "QTR", "Eurostar", "tanker")
- domain (strictly one of: "ALL", "FLT", "MIL", "SEA", "SUB", "SAT", "TRN", "REF")
- scanLat and scanLng (real decimal coordinates of the primary country/airport/port/station; use 0 and 0 only if truly global/orbital)
- scanLabel (short label, e.g. "London Heathrow (EGLL)" or "India")
- rationale (1 short sentence)`,
      {
        type: 'object',
        properties: {
          country: { type: 'string' },
          departure: { type: 'string' },
          landing: { type: 'string' },
          keyword: { type: 'string' },
          domain: { type: 'string', enum: ['ALL', 'FLT', 'MIL', 'SEA', 'SUB', 'SAT', 'TRN', 'REF'] },
          scanLat: { type: 'number' },
          scanLng: { type: 'number' },
          scanLabel: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['country', 'departure', 'landing', 'keyword', 'domain', 'scanLat', 'scanLng', 'scanLabel', 'rationale'],
      },
      'minimal',
      10 * 60 * 1000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...(typeof result.data === 'object' && result.data !== null ? (result.data as Record<string, unknown>) : {}),
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // AI Operator, Standard Crew Roles & Hangar / Home-Base Intelligence Dossier
  // STRICT PRIVACY RULE: Never invent personal pilot, captain, or crew member names!
  if (method === 'POST' && pathname === '/api/ai/asset-dossier') {
    const callsign = typeof body.callsign === 'string' ? body.callsign.trim().slice(0, 80) : '';
    const type = typeof body.type === 'string' ? body.type.trim().slice(0, 40) : 'Airborne';
    const organization = typeof body.organization === 'string' ? body.organization.trim().slice(0, 140) : '';
    const registration = typeof body.registration === 'string' ? body.registration.trim().slice(0, 40) : '';
    const aircraftOrVesselType = typeof body.aircraftOrVesselType === 'string' ? body.aircraftOrVesselType.trim().slice(0, 100) : '';
    const originLabel = typeof body.originLabel === 'string' ? body.originLabel.trim().slice(0, 100) : '';
    const destinationLabel = typeof body.destinationLabel === 'string' ? body.destinationLabel.trim().slice(0, 100) : '';
    const country = typeof body.country === 'string' ? body.country.trim().slice(0, 80) : '';

    if (!callsign) {
      return { status: 400, data: { error: 'callsign is required for asset dossier generation.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a senior aviation, maritime, and satellite intelligence analyst. Compile a professional target dossier covering operator profile, standard crew operational roles (without inventing any individual personal names), home base / hangar / port facilities, and maintenance MRO hub.',
      `Target Details:
- Callsign / Name: ${callsign}
- Domain Type: ${type}
- Organization / Registered Owner: ${organization || 'Unknown'}
- Tail Number / Registration / MMSI: ${registration || 'N/A'}
- Aircraft / Vessel Class: ${aircraftOrVesselType || 'Standard Commercial'}
- Origin / Route: ${originLabel || 'Unfiled'} -> ${destinationLabel || 'Unfiled'}
- Region / Country: ${country || 'Global'}

Generate a professional intelligence briefing covering:
1. crewStatus: A strict privacy statement noting that individual pilot/captain/crew personal names are not publicly broadcast over transponders, detailing standard crew operational roles instead.
2. typicalCrewRoles: Array of 3-4 standard professional crew roles (e.g. ["Captain / Pilot in Command", "First Officer", "Flight Dispatcher"]).
3. homeBaseHangar: Likely home base airport, airline hub, or primary maritime port of registry.
4. maintenanceHub: Primary MRO (Maintenance, Repair, Overhaul) or shipyard base for this operator.
5. operatorOverview: 2 sentences describing the operator fleet and strategic route network.
6. aircraftOrVesselSpecs: Technical overview of the aircraft or vessel class and performance profile.
7. dataTransparency: Statement on ADSB.lol / Fintraffic Digitraffic / HexDB / CelesTrak open-source live verification.`,
      {
        type: 'object',
        properties: {
          crewStatus: { type: 'string' },
          typicalCrewRoles: { type: 'array', items: { type: 'string' } },
          homeBaseHangar: { type: 'string' },
          maintenanceHub: { type: 'string' },
          operatorOverview: { type: 'string' },
          aircraftOrVesselSpecs: { type: 'string' },
          dataTransparency: { type: 'string' },
        },
        required: [
          'crewStatus',
          'typicalCrewRoles',
          'homeBaseHangar',
          'maintenanceHub',
          'operatorOverview',
          'aircraftOrVesselSpecs',
          'dataTransparency',
        ],
      },
      'minimal',
      20 * 60 * 1000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ...result.data, generatedAt: new Date().toISOString() },
    };
  }

  // AI Country Briefing Endpoint
  if (method === 'POST' && pathname === '/api/ai/country-brief') {
    const countryName = typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 100) : '';
    if (!countryName) {
      return { status: 400, data: { error: 'countryName is required.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a senior geopolitical intelligence director. Provide a comprehensive 15-parameter strategic assessment for the requested country.',
      `Country: ${countryName}
Provide a structured geopolitical brief covering:
- executiveSummary: 2 concise executive sentences.
- stabilityIndex: number 0 to 100.
- riskLevel: exactly one of "Low", "Moderate", "Elevated", "High", "Critical".
- keyVulnerability: primary strategic vulnerability.
- strategicRecommendations: array of 3 actionable intelligence recommendations.`,
      {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          stabilityIndex: { type: 'number' },
          riskLevel: { type: 'string', enum: ['Low', 'Moderate', 'Elevated', 'High', 'Critical'] },
          keyVulnerability: { type: 'string' },
          strategicRecommendations: { type: 'array', items: { type: 'string' } },
        },
        required: ['executiveSummary', 'stabilityIndex', 'riskLevel', 'keyVulnerability', 'strategicRecommendations'],
      },
      'low',
      30 * 60 * 1000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ...result.data, generatedAt: new Date().toISOString() },
    };
  }

  // AI Daily Intel Dispatch Generation Endpoint
  if (method === 'POST' && pathname === '/api/ai/daily-intel-dispatch') {
    const targetDate = typeof body.date === 'string' ? body.date : nowIstDate();
    const automated = Boolean(body.automated);

    const result = await runStructuredAi(
      apiKey,
      'You are the Meridian Desk Chief Intelligence Officer. Compile an executive daily intelligence dispatch summarizing open-source watchlist posture, active maritime/aviation bottlenecks, and priority watchpoints for the day.',
      `Date: ${targetDate}
Generate a structured executive intelligence dispatch:
- headline: Concise compelling headline for the day's strategic posture.
- threatLevel: Exactly one of "Routine", "Elevated", "High", "Critical".
- executiveSummary: 2-3 sentences summarizing global risk indicators, logistics choke points, and watchlist updates.
- categorizedItems: Array of 4 items with:
  * category ("Maritime Logistics", "Aviation Corridors", "Cyber & Dark-Web Exposure", "Geopolitical Watchlist")
  * severity ("Info", "Elevated", "High")
  * basis ("Verified Live Data", "Corroborated", "Single Source")
  * title (short title)
  * summary (2 sentences)
  * source (e.g. "ADSB.lol / Fintraffic AIS / CSL")
- priorityWatchpoints: Array of 3 specific watchpoints for agents today.
- recommendedActions: Array of 3 actionable intelligence recommendations.
- confidenceNote: Admiralty system confidence note.`,
      {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          threatLevel: { type: 'string', enum: ['Routine', 'Elevated', 'High', 'Critical'] },
          executiveSummary: { type: 'string' },
          categorizedItems: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: { type: 'string' },
                severity: { type: 'string', enum: ['Info', 'Elevated', 'High'] },
                basis: { type: 'string', enum: ['Verified Live Data', 'Corroborated', 'Single Source'] },
                title: { type: 'string' },
                summary: { type: 'string' },
                source: { type: 'string' },
              },
              required: ['category', 'severity', 'basis', 'title', 'summary', 'source'],
            },
          },
          priorityWatchpoints: { type: 'array', items: { type: 'string' } },
          recommendedActions: { type: 'array', items: { type: 'string' } },
          confidenceNote: { type: 'string' },
        },
        required: [
          'headline',
          'threatLevel',
          'executiveSummary',
          'categorizedItems',
          'priorityWatchpoints',
          'recommendedActions',
          'confidenceNote',
        ],
      },
      'low',
      15 * 60 * 1000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }

    const payload: AlertDispatchPayload = {
      date: targetDate,
      generatedAt: new Date().toISOString(),
      ...(result.data as Omit<AlertDispatchPayload, 'date' | 'generatedAt'>),
    };

    if (automated) {
      await sendDailyIntelAlerts({ dispatch: payload, automated: true });
    }

    return {
      status: 200,
      data: payload,
    };
  }

  // Daily Intel Alert Status & Configuration Endpoint
  if (method === 'GET' && pathname === '/api/alerts/status') {
    const status = getAlertStatus();
    return {
      status: 200,
      data: status,
    };
  }

  // Manual Trigger Endpoint for Daily Intel Alerts
  if (method === 'POST' && pathname === '/api/alerts/trigger-dispatch') {
    const targetDate = typeof body.date === 'string' ? body.date : nowIstDate();
    const generated = await handleApiRequest({
      method: 'POST',
      pathname: '/api/ai/daily-intel-dispatch',
      query: {},
      body: { date: targetDate, automated: false },
      apiKey: apiKey ?? undefined,
    });
    if (generated.status !== 200 || !generated.data || typeof generated.data !== 'object') {
      return {
        status: generated.status >= 400 ? generated.status : 500,
        data: { error: 'Failed to generate dispatch for manual trigger.' },
      };
    }
    const delivery = await sendDailyIntelAlerts({
      dispatch: generated.data as AlertDispatchPayload,
      automated: false,
    });
    return {
      status: 200,
      data: {
        date: targetDate,
        dispatch: generated.data,
        delivery,
        status: getAlertStatus(),
      },
    };
  }

  // External scheduler webhook (e.g. Cloud Scheduler / cron-job.org) for scale-to-zero hosts
  if (method === 'POST' && pathname === '/api/alerts/cron') {
    const cfg = getAlertProviderConfig();
    const expectedSecret = (process.env.CRON_SECRET || '').trim();
    if (cfg.cronProtected && expectedSecret) {
      const rawAuth = getHeader('Authorization');
      const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth || '';
      const rawCustom = getHeader('x-cron-secret');
      const customHeader = Array.isArray(rawCustom) ? rawCustom[0] : rawCustom || '';
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (bearerToken !== expectedSecret && customHeader.trim() !== expectedSecret) {
        return { status: 401, data: { error: 'Unauthorized cron trigger.' } };
      }
    }

    const targetDate = nowIstDate();
    const generated = await handleApiRequest({
      method: 'POST',
      pathname: '/api/ai/daily-intel-dispatch',
      query: {},
      body: { date: targetDate, automated: true },
      apiKey: apiKey ?? undefined,
    });
    if (generated.status !== 200 || !generated.data || typeof generated.data !== 'object') {
      return {
        status: generated.status >= 400 ? generated.status : 500,
        data: {
          error:
            (generated.data as { error?: string } | null)?.error ||
            'Automated daily Intel dispatch failed.',
          status: getAlertStatus(),
        },
      };
    }

    const delivery = await sendDailyIntelAlerts({
      dispatch: generated.data as AlertDispatchPayload,
      automated: true,
    });
    return {
      status: 200,
      data: {
        date: targetDate,
        delivery,
        status: getAlertStatus(),
      },
    };
  }

  // Multi-user WebRTC room presence & signaling endpoints (real-time room relay + polling fallback)
  if (method === 'GET' && pathname === '/api/rtc/room') {
    const roomId = query.roomId || '';
    const peerId = query.peerId || '';
    const sinceMs = Number(query.since || 0) || 0;
    return {
      status: 200,
      data: getRoomSnapshot(roomId, peerId, sinceMs),
    };
  }

  if (method === 'POST' && (pathname === '/api/rtc/join' || pathname === '/api/rtc/state')) {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
    if (!peerId) {
      return { status: 400, data: { error: 'peerId is required.' } };
    }
    const callType =
      body.callType === 'voice' || body.callType === 'listen' ? body.callType : 'video';
    const joined = upsertRoomPeer(roomId, {
      peerId,
      displayName: typeof body.displayName === 'string' ? body.displayName : 'Desk Agent',
      uid: typeof body.uid === 'string' ? body.uid : undefined,
      inCall: Boolean(body.inCall),
      callType,
      micEnabled: body.micEnabled !== false,
      camEnabled: body.camEnabled !== false,
      screenSharing: Boolean(body.screenSharing),
    });
    return {
      status: 200,
      data: joined,
    };
  }

  if (method === 'POST' && pathname === '/api/rtc/leave') {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
    if (!peerId) {
      return { status: 400, data: { error: 'peerId is required.' } };
    }
    return {
      status: 200,
      data: removeRoomPeer(roomId, peerId),
    };
  }

  if (method === 'POST' && pathname === '/api/rtc/signal') {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const fromPeerId = typeof body.fromPeerId === 'string' ? body.fromPeerId.trim() : '';
    const type = body.type as RtcSignalRecord['type'];
    const result = relayRoomSignal(roomId, {
      signalId: typeof body.signalId === 'string' ? body.signalId : '',
      fromPeerId,
      toPeerId: typeof body.toPeerId === 'string' ? body.toPeerId : undefined,
      type,
      sdp:
        body.sdp && typeof body.sdp === 'object' && !Array.isArray(body.sdp)
          ? (body.sdp as RtcSignalRecord['sdp'])
          : undefined,
      candidates: Array.isArray(body.candidates)
        ? (body.candidates as RtcSignalRecord['candidates'])
        : undefined,
    });
    if (!result.ok) {
      return { status: 400, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ok: true, signal: result.record },
    };
  }

  // AI 3D Observatory Geodetic & Solar Analyst (Gemini Helium, IST reference)
  if (method === 'POST' && pathname === '/api/ai/observatory-brief') {
    const istDateLabel = String(body.istDateLabel || nowIstDate());
    const istLabel = String(body.istLabel || '');
    const solarLngLabel = String(body.solarLngLabel || '');
    const antipodalLngLabel = String(body.antipodalLngLabel || '');
    const solarDeclinationDeg = Number(body.solarDeclinationDeg ?? 0);
    const solarHemisphere = String(body.solarHemisphere || 'Equatorial');
    const istSiderealLabel = String(body.istSiderealLabel || '');
    const julianDate = Number(body.julianDate ?? 0);
    const dayOfYear = Number(body.dayOfYear ?? 1);
    const inspectLngLabel = String(body.inspectLngLabel || '082°30′E');
    const inspectLng = Number(body.inspectLng ?? 82.5);
    const localSolarLabel = String(body.localSolarLabel || '');
    const solarNoonIstLabel = String(body.solarNoonIstLabel || '');
    const istOffsetLabel = String(body.istOffsetLabel || 'IST ±00:00');
    const deltaSolarDeg = String(body.deltaSolarDeg || '0.0');
    const daylightHint = String(body.daylightHint || '');
    const activeFace = String(body.activeFace || 'FRONT');
    const azimuthDeg = Number(body.azimuthDeg ?? 0);
    const elevationDeg = Number(body.elevationDeg ?? 0);
    const sectorLabel = String(body.sectorLabel || 'N');
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 400) : '';

    const systemInstruction =
      'You are a senior geodetic, astronomical, and strategic geography analyst for Meridian Desk. All timings MUST be expressed exclusively in IST (Indian Standard Time, 82.5°E). Never reference UTC or GMT in output copy. Provide crisp, factual, institutional analysis with zero filler or fictional claims.';

    const prompt = [
      `Current IST: ${istDateLabel} ${istLabel}`,
      `Sub-Solar Meridian: ${solarLngLabel} | Antipodal: ${antipodalLngLabel}`,
      `Solar Declination: ${solarDeclinationDeg}° (${solarHemisphere}) | Day of Year: ${dayOfYear} | JD: ${julianDate.toFixed(4)} | IST Sidereal (82.5°E): ${istSiderealLabel}`,
      `Inspected Meridian: ${inspectLngLabel} (${inspectLng}°) | Local Solar: ${localSolarLabel} | Solar Noon: ${solarNoonIstLabel} | Offset: ${istOffsetLabel} | Angular Distance to Sun: ${deltaSolarDeg}° (${daylightHint})`,
      `3D Instrument Orientation: ${activeFace} Dial, Azimuth ${azimuthDeg}° (${sectorLabel}), Elevation ${elevationDeg}°`,
      question ? `Analyst Question: ${question}` : 'Provide a comprehensive strategic-geodetic meridian briefing for the inspected longitude and live solar terminator.',
    ].join('\n');

    const schema = {
      type: 'object',
      properties: {
        headline: { type: 'string', description: 'Short authoritative headline referencing the meridian.' },
        solarZoneAssessment: { type: 'string', description: '2 concise sentences on daylight/terminator position and seasonal declination impact.' },
        geodeticSummary: { type: 'string', description: '2 concise sentences covering IST alignment, antipodal geography, and longitude band.' },
        strategicCorridors: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              role: { type: 'string' },
              alignmentNote: { type: 'string' },
            },
            required: ['name', 'role', 'alignmentNote'],
          },
          description: 'Up to 4 real maritime straits, aviation hubs, land corridors, or energy zones near the inspected longitude.',
        },
        daylightWindowNote: { type: 'string', description: 'Practical IST operational window note for observation and imagery.' },
        watchAreas: {
          type: 'array',
          items: { type: 'string' },
          description: '3 concise geographic or operational watch areas along this meridian belt.',
        },
        answer: { type: 'string', description: 'Direct concise answer to the analyst question if provided, otherwise key takeaway.' },
      },
      required: [
        'headline',
        'solarZoneAssessment',
        'geodeticSummary',
        'strategicCorridors',
        'daylightWindowNote',
        'watchAreas',
        'answer',
      ],
    };

    const result = await runStructuredAi(
      apiKey,
      systemInstruction,
      prompt,
      schema,
      'low',
      question ? 0 : 120_000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...result.data,
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Topic-Specific Documentary Photo Compiler & Merger (100% Free-Tier Gemini Helium + Wikimedia/NASA Archives)
  if (method === 'POST' && pathname === '/api/ai/topic-image') {
    const kind = String(body.kind || 'news').toLowerCase();
    const title = String(body.title || '').trim().slice(0, 220);
    const region = String(body.region || '').trim().slice(0, 100);
    const summary = String(body.summary || '').trim().slice(0, 480);
    const forceRegenerate = Boolean(body.forceRegenerate);

    if (!title) {
      return { status: 400, data: { error: 'Topic title is required to compile an editorial photograph.' } };
    }

    const cacheKey = `${kind}::${title.toLowerCase()}::${region.toLowerCase()}::${summary.slice(0, 100).toLowerCase()}`;
    if (!forceRegenerate) {
      const existing = topicImageCache.get(cacheKey);
      if (existing && Date.now() < existing.expiresAt) {
        return {
          status: 200,
          data: {
            imageDataUrl: existing.imageDataUrl,
            secondaryImageDataUrl: existing.secondaryImageDataUrl,
            compiledCaption: existing.compiledCaption,
            attribution: existing.attribution,
            promptUsed: existing.promptUsed,
            cacheKey,
            cached: true,
            generatedAt: existing.generatedAt,
          },
        };
      }
    }

    // Step 1: Use free-tier Gemini Helium to blend the topic, region, and factual matter
    // into distinct photographic archive search queries & a tailored documentary caption.
    const cleanRegion = region && region !== 'Global' && region !== 'Global Fusion' ? region : '';
    const cleanMatterKeywords = summary
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3 && !/^(with|from|that|this|into|across|about|over|near|their|have|been)$/i.test(w))
      .slice(0, 4)
      .join(' ');
    let primaryQueries: string[] = [
      cleanRegion ? `${title} ${cleanRegion}` : title,
      title,
      cleanRegion || `${title} infrastructure`,
    ];
    let secondaryQueries: string[] = [
      cleanMatterKeywords ? `${cleanRegion ? `${cleanRegion} ` : ''}${cleanMatterKeywords}` : title,
      kind === 'country' ? `${title.split('(')[0].trim()} port infrastructure` : `${title} port skyline`,
    ];
    let nasaQuery = cleanRegion || title.split('(')[0].trim();
    let compiledCaption = summary
      ? `${title}${cleanRegion ? ` (${cleanRegion})` : ''} — ${summary.slice(0, 110)}`
      : `${title}${cleanRegion ? ` · ${cleanRegion}` : ''}`;

    const aiDirResult = await runStructuredAi(
      apiKey,
      'You are an editorial photo researcher and documentary director for an international intelligence brief. Given a section, topic title, region, and matter, devise distinct real-world encyclopedic & NASA photography search queries (such as landmark cities, maritime straits, ports, power plants, rail corridors, summits, data centers, or orbital Earth regions) that uniquely visualize THIS exact topic and matter. Keep every query 2-4 simple noun words ideal for Wikipedia photo search — NEVER use vague adjectives or demographic names. Also write one concise factual 10-16 word documentary photo caption merging the place and matter.',
      `Section: ${kind}\nTitle: ${title}\nRegion: ${region || 'Global'}\nMatter: ${summary || 'Strategic profile'}`,
      {
        type: 'object',
        properties: {
          primaryQueries: {
            type: 'array',
            items: { type: 'string' },
            description: '3 distinct English Wikipedia/landmark search phrases specific to the primary place or event.',
          },
          secondaryQueries: {
            type: 'array',
            items: { type: 'string' },
            description: '2 distinct English Wikipedia search phrases visualizing the physical infrastructure, ships, pipelines, rail, or summit.',
          },
          nasaQuery: {
            type: 'string',
            description: 'Short 2-3 word geographic/Earth feature name for NASA orbital photography.',
          },
          compiledCaption: {
            type: 'string',
            description: '10-16 word institutional documentary photo caption blending topic, region, and matter.',
          },
        },
        required: ['primaryQueries', 'secondaryQueries', 'nasaQuery', 'compiledCaption'],
      },
      'minimal',
      forceRegenerate ? 0 : 300_000
    );

    if (aiDirResult.ok) {
      const data = aiDirResult.data;
      if (Array.isArray(data.primaryQueries) && data.primaryQueries.length > 0) {
        const cleaned = data.primaryQueries.map((q) => String(q).trim()).filter(Boolean);
        if (cleaned.length > 0) primaryQueries = cleaned.slice(0, 3);
      }
      if (Array.isArray(data.secondaryQueries) && data.secondaryQueries.length > 0) {
        const cleaned = data.secondaryQueries.map((q) => String(q).trim()).filter(Boolean);
        if (cleaned.length > 0) secondaryQueries = cleaned.slice(0, 2);
      }
      if (typeof data.nasaQuery === 'string' && data.nasaQuery.trim()) {
        nasaQuery = data.nasaQuery.trim();
      }
      if (typeof data.compiledCaption === 'string' && data.compiledCaption.trim()) {
        compiledCaption = data.compiledCaption.trim();
      }
    }

    // Track already-used photo URLs across other cached topics so different topics receive unique photographs
    const alreadyUsedUrls = new Set<string>();
    for (const [k, v] of topicImageCache.entries()) {
      if (k !== cacheKey && v.sourceUrl) {
        alreadyUsedUrls.add(v.sourceUrl);
      } else if (k === cacheKey && forceRegenerate && v.sourceUrl) {
        alreadyUsedUrls.add(v.sourceUrl);
      }
    }

    // Step 2: Fetch real documentary photo candidates in parallel from Wikipedia & NASA archives
    const [primaryHitsList, secondaryHitsList, nasaHits] = await Promise.all([
      Promise.all(primaryQueries.map((q) => searchWikipediaPhotos(q, headers))),
      Promise.all(secondaryQueries.map((q) => searchWikipediaPhotos(q, headers))),
      searchNasaPhotos(nasaQuery, headers),
    ]);

    const primaryPool = primaryHitsList.flat();
    const secondaryPool = [...secondaryHitsList.flat(), ...nasaHits];

    const pickUnused = (pool: ArchivePhotoCandidate[], extraExcluded?: Set<string>) => {
      const fresh = pool.find(
        (c) => !alreadyUsedUrls.has(c.url) && !(extraExcluded && extraExcluded.has(c.url))
      );
      return fresh || pool.find((c) => !(extraExcluded && extraExcluded.has(c.url))) || null;
    };

    const primaryCandidate = pickUnused(primaryPool) || pickUnused(secondaryPool);
    if (!primaryCandidate) {
      return {
        status: 502,
        data: { error: 'No matching documentary photographs found for this topic. Try regenerating.' },
      };
    }

    const usedInPair = new Set<string>([primaryCandidate.url]);
    const secondaryCandidate = pickUnused(secondaryPool, usedInPair) || pickUnused(primaryPool, usedInPair);

    const [primaryDataUrl, secondaryDataUrl] = await Promise.all([
      fetchArchivePhotoAsDataUrl(primaryCandidate.url, headers),
      secondaryCandidate ? fetchArchivePhotoAsDataUrl(secondaryCandidate.url, headers) : Promise.resolve(null),
    ]);

    if (!primaryDataUrl) {
      return {
        status: 502,
        data: { error: 'Unable to retrieve photographic bytes from documentary archive.' },
      };
    }

    const attribution = secondaryCandidate && secondaryDataUrl
      ? `${primaryCandidate.source} + ${secondaryCandidate.source}`
      : primaryCandidate.source;
    const promptUsed = `Merged Queries: ${primaryQueries[0]}${secondaryQueries[0] ? ` + ${secondaryQueries[0]}` : ''}`;
    const generatedAt = formatIstDateTime(new Date());

    if (topicImageCache.size >= TOPIC_IMAGE_CACHE_MAX) {
      const oldest = topicImageCache.keys().next().value;
      if (oldest) topicImageCache.delete(oldest);
    }
    topicImageCache.set(cacheKey, {
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      imageDataUrl: primaryDataUrl,
      secondaryImageDataUrl: secondaryDataUrl || undefined,
      compiledCaption,
      attribution,
      sourceUrl: primaryCandidate.url,
      promptUsed,
      generatedAt,
    });

    return {
      status: 200,
      data: {
        imageDataUrl: primaryDataUrl,
        secondaryImageDataUrl: secondaryDataUrl || undefined,
        compiledCaption,
        attribution,
        promptUsed,
        cacheKey,
        cached: false,
        generatedAt,
      },
    };
  }

  return {
    status: 404,
    data: { error: `API endpoint not found: ${method} ${pathname}` },
  };
}

function inputHeaders(input: ApiRequestInput, key = 'authorization'): string | undefined {
  if (!input.headers) return undefined;
  const val = input.headers[key] || input.headers[key.toLowerCase()] || input.headers[key.toUpperCase()];
  if (Array.isArray(val)) return val[0];
  return val;
}

interface ArchivePhotoCandidate {
  url: string;
  title: string;
  source: string;
}

function isCleanPhotoUrl(url: string, title: string): boolean {
  const lower = `${url} ${title}`.toLowerCase();
  if (!/^https:\/\//i.test(url)) return false;
  if (/\.(svg|gif|pdf|ogv|webm)(\?|$)/i.test(url)) return false;
  const rejectTerms = [
    'flag_of_',
    'coat_of_arms',
    'emblem_of_',
    'seal_of_',
    'location_map',
    'locator_map',
    'orthographic_projection',
    '_in_the_world',
    '_in_its_region',
    'commons-logo',
    'wikinews',
    'crystal_clear',
    'ambox',
    'icon',
  ];
  return !rejectTerms.some((term) => lower.includes(term));
}

async function searchWikipediaPhotos(
  queryTerm: string,
  headers: Record<string, string>
): Promise<ArchivePhotoCandidate[]> {
  const cleanQ = queryTerm.trim();
  if (!cleanQ) return [];
  const results: ArchivePhotoCandidate[] = [];
  const qTokens = cleanQ
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      cleanQ
    )}&gsrlimit=6&prop=pageimages|info&piprop=thumbnail&pithumbsize=960&format=json`;
    const resp = await withTimeout(fetch(url, { headers }), 5500, 'Wikipedia image search timeout');
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      query?: {
        pages?: Record<
          string,
          { index?: number; title?: string; thumbnail?: { source?: string; width?: number; height?: number } }
        >;
      };
    };
    const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    for (const p of pages) {
      const src = p.thumbnail?.source;
      const w = p.thumbnail?.width ?? 0;
      const h = p.thumbnail?.height ?? 0;
      const pTitle = p.title || cleanQ;
      const titleLower = pTitle.toLowerCase();
      const tokenMatch =
        qTokens.length === 0 || qTokens.some((tok) => titleLower.includes(tok)) || (p.index ?? 99) === 1;
      if (src && w >= 480 && w >= h && tokenMatch && isCleanPhotoUrl(src, pTitle)) {
        results.push({ url: src, title: pTitle, source: `Wikimedia (${pTitle})` });
      }
    }

    // If the top Wikipedia hit was rejected as a map/flag, inspect the article's embedded photographs
    if (results.length === 0 && pages[0]?.title) {
      const topTitle = pages[0].title;
      const imgUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        topTitle
      )}&generator=images&gimlimit=16&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=960&format=json`;
      const imgResp = await withTimeout(fetch(imgUrl, { headers }), 5500, 'Wikipedia gallery search timeout');
      if (imgResp.ok) {
        const imgData = (await imgResp.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                imageinfo?: Array<{ mime?: string; width?: number; height?: number; thumburl?: string }>;
              }
            >;
          };
        };
        for (const f of Object.values(imgData.query?.pages ?? {})) {
          const info = f.imageinfo?.[0];
          const src = info?.thumburl;
          const w = info?.width ?? 0;
          const h = info?.height ?? 0;
          const fTitle = f.title || topTitle;
          if (
            src &&
            (info?.mime === 'image/jpeg' || info?.mime === 'image/webp') &&
            w >= 700 &&
            w > h * 1.05 &&
            isCleanPhotoUrl(src, fTitle)
          ) {
            results.push({ url: src, title: fTitle, source: `Wikimedia (${topTitle})` });
          }
        }
      }
    }
  } catch {
    // Non-fatal archive lookup miss
  }
  return results;
}

async function searchNasaPhotos(
  queryTerm: string,
  headers: Record<string, string>
): Promise<ArchivePhotoCandidate[]> {
  const cleanQ = queryTerm.trim();
  if (!cleanQ) return [];
  try {
    const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(
      cleanQ
    )}&media_type=image&page_size=5`;
    const resp = await withTimeout(fetch(url, { headers }), 5500, 'NASA image archive timeout');
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      collection?: {
        items?: Array<{
          data?: Array<{ title?: string }>;
          links?: Array<{ href?: string; rel?: string }>;
        }>;
      };
    };
    const out: ArchivePhotoCandidate[] = [];
    for (const item of data.collection?.items ?? []) {
      const href = item.links?.find((l) => l.href && /^https:\/\//i.test(l.href))?.href;
      const title = item.data?.[0]?.title || cleanQ;
      if (href && isCleanPhotoUrl(href, title)) {
        out.push({ url: href, title, source: 'NASA Earth Imagery' });
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchArchivePhotoAsDataUrl(
  url: string,
  headers: Record<string, string>
): Promise<string | null> {
  try {
    const resp = await withTimeout(fetch(url, { headers }), 7500, 'Photo fetch timeout');
    if (!resp.ok) return null;
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    if (!contentType.startsWith('image/')) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 2_400_000) return null;
    return `data:${contentType.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function getGeminiClient(rawKey?: string): GoogleGenAI | null {
  const apiKey = resolveApiKey(rawKey);
  if (!apiKey) return null;
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 20000,
      },
    });
  }
  return cachedAiClient;
}

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
function getAudioGeminiClient(rawKey?: string): GoogleGenAI | null {
  const apiKey = resolveApiKey(rawKey);
  if (!apiKey) return null;
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission denied or invalid. Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached for the Gemini API. Please retry shortly.',
    };
  }
  return {
    status: 500,
    message: raw || 'Unable to complete intelligence request.',
  };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, num: string) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(regex);
  return m ? m[1].trim() : '';
}

async function runStructuredAi(
  rawKey: string | null,
  systemInstruction: string,
  prompt: string,
  responseSchema: Record<string, unknown>,
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high' = 'minimal',
  cacheTtlMs = 0
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  const ai = getGeminiClient(rawKey || undefined);
  if (!ai) {
    return {
      status: 503,
      ok: false,
      error: 'Gemini API key not configured. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  const cacheKey = cacheTtlMs > 0 ? `${thinkingLevel}::${systemInstruction}::${prompt}` : '';
  if (cacheKey) {
    const cached = getCachedAiJson(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }
  }

  try {
    const interaction = await withTimeout(
      ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: `${systemInstruction} Be concise and return JSON immediately.`,
        generation_config: {
          thinking_level: thinkingLevel,
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: responseSchema,
        },
        store: false,
      }),
      18000,
      'AI request timed out. Please retry.'
    );

    const text = interaction.output_text ? interaction.output_text.trim() : '';
    if (!text) {
      return { status: 502, ok: false, error: 'Empty response received from Gemini Helium.' };
    }

    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 502, ok: false, error: 'Expected JSON object response from Gemini Helium.' };
    }
    const resultObj = parsed as Record<string, unknown>;
    if (cacheKey && cacheTtlMs > 0) {
      setCachedAiJson(cacheKey, resultObj, cacheTtlMs);
    }
    return { ok: true, data: resultObj };
  } catch (err) {
    const parsed = extractGeminiError(err);
    return { ok: false, status: parsed.status, error: parsed.message };
  }
}
