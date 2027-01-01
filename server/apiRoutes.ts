import { GoogleGenAI } from '@google/genai/web';
import { computeOrbitalTrack, type TleRecord } from '../src/utils/orbital';
import {
  buildOrbitalGroundTrack,
  propagateOrbitalPosition,
  type CelesTrakGpRecord,
} from '../src/utils/gaiaTerrainMath';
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
import { GLOBAL_RAIL_CORRIDORS } from '../src/data/globalRailCatalog';
import { WORLD_RAIL_STATION_BY_ID } from '../src/data/globalAllRailTypes';
import { fetchLiveStationBoard, fetchNearbyOsmRailStations } from './railLiveFeeds';
import { WORLD_AIRLINE_HUB_BY_ID } from '../src/data/globalAllAirlineTypes';
import { fetchAirportLiveBoard, fetchNearbyOsmAirports } from './aviationLiveFeeds';
import {
  canonicalizeOsintUrl,
  computeContentFingerprint,
  extractPlainTextFromHtml,
  isPathAllowedByRobots,
  normalizeIsoOrDate,
  parseRobotsTxt,
  parseRssOrAtomFeed,
  validatePublicHttpUrl,
} from '../src/utils/publicOsint';
import type { PublicOsintSourceType, RobotsPolicyStatus, SourceOriginLayer } from '../src/types/intel';
import { parseOsmOverpassBuildings } from '../src/utils/osmBuildings';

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

const MERIDIAN_AI_MODEL = 'gemini-3.5-flash-lite';
const MERIDIAN_AI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-helium'] as const;
const aiModelCooldownUntil = new Map<string, number>();
const MERIDIAN_AUDIO_MODEL = 'gemini-3.5-transcribe';

function getOrderedAiModels(): string[] {
  const now = Date.now();
  const ready = MERIDIAN_AI_FALLBACK_MODELS.filter((m) => (aiModelCooldownUntil.get(m) ?? 0) <= now);
  return ready.length > 0 ? [...ready] : [...MERIDIAN_AI_FALLBACK_MODELS];
}

function normalizeThinkingForModel(
  model: string,
  level: 'minimal' | 'low' | 'medium' | 'high'
): 'minimal' | 'low' | 'medium' | 'high' {
  if (level === 'minimal' && model !== 'gemini-helium' && model !== 'gemini-3.5-flash-lite') {
    return 'low';
  }
  return level;
}

function recordAiModelError(model: string, errMsg: string): void {
  if (errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('Rate limit')) {
    aiModelCooldownUntil.set(model, Date.now() + 30 * 60 * 1000);
  } else if (errMsg.toLowerCase().includes('timed out') || errMsg.toLowerCase().includes('timeout')) {
    aiModelCooldownUntil.set(model, Date.now() + 2 * 60 * 1000);
  }
}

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
        for (const candidateModel of getOrderedAiModels()) {
          try {
            const interaction = await withTimeout(
              ai.interactions.create({
                model: candidateModel,
                input: `Summarize these live headlines for query "${q}" (region: ${region || 'Global'}, focus: ${focus}) in 3 crisp OSINT sentences. Rely strictly on these headlines.\n${sources
                  .slice(0, 8)
                  .map((s, i) => `${i + 1}. ${s.title} (${s.source || 'News'})`)
                  .join('\n')}`,
                system_instruction: 'Concise OSINT news analyst. Reply immediately with 3 short factual sentences.',
                generation_config: { thinking_level: normalizeThinkingForModel(candidateModel, 'minimal') },
                store: false,
              }),
              15000,
              'Gemini summary timed out'
            );
            if (interaction.output_text?.trim()) {
              summary = interaction.output_text.trim();
              break;
            }
          } catch (err) {
            recordAiModelError(candidateModel, err instanceof Error ? err.message : String(err));
          }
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

    const refTime = new Date().toISOString();
    orgCounts.referenceCorridors = 0;

    // Parse Live GPS Trains (Fintraffic Digitraffic Finland Rail — real live GPS only)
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
      tracks.push(...liveSet);
      orgCounts.trains = liveSet.length;
      orgCounts.domesticTrains = liveSet.filter((tr) => tr.scope === 'domestic').length;
      orgCounts.internationalTrains = liveSet.filter((tr) => tr.scope === 'international').length;
      feedStatus.trains =
        liveSet.length > 0 ? `live (${liveSet.length} GPS trains)` : 'unavailable';
    } else {
      orgCounts.trains = 0;
      orgCounts.domesticTrains = 0;
      orgCounts.internationalTrains = 0;
      feedStatus.trains = 'viewport_mode';
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      viewportScan: isViewportScan,
      counts: orgCounts,
      feedStatus,
      note: 'Real live telemetry only: Aircraft (ADSB.lol / ADSB.fi live), Vessels (Fintraffic Digitraffic Marine AIS), Satellites (WhereTheISS NORAD 25544 + NASA/NORAD/CelesTrak TLE), and Trains (Fintraffic live GPS rail). Static rail infrastructure corridors remain available on the Rail Corridors GIS layer.',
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
    const isoCode = typeof body.isoCode === 'string' ? body.isoCode.trim().slice(0, 10) : '';
    const region = typeof body.region === 'string' ? body.region.trim().slice(0, 100) : '';
    const capital = typeof body.capital === 'string' ? body.capital.trim().slice(0, 100) : '';
    const existingOverview = typeof body.existingOverview === 'string' ? body.existingOverview.trim().slice(0, 1500) : '';
    const parametersSummary = typeof body.parametersSummary === 'string' ? body.parametersSummary.trim().slice(0, 6000) : '';

    if (!countryName) {
      return { status: 400, data: { error: 'countryName is required.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a senior strategic intelligence director preparing a draft brief pending human analyst review. Ground claims in supplied dossier context and public macro realities without fabricating URLs, live telemetry numbers, or verified source attributions.',
      `Country: ${countryName}${isoCode ? ` (${isoCode})` : ''}${region ? ` — Region: ${region}` : ''}${capital ? `, Capital: ${capital}` : ''}
Existing Overview: ${existingOverview || 'None recorded'}
Recorded Dossier Notes:
${parametersSummary || 'None provided — flag gaps where collection is needed.'}

Generate a structured strategic draft brief matching these exact fields:
- executiveSummary: 2 concise executive sentences summarizing structural posture.
- strategicOutlook: 2-3 sentences on 6-to-18 month geopolitical trajectory.
- geopoliticalVulnerabilities: array of 3-4 concise strategic vulnerabilities.
- criticalInfrastructure: 1-2 sentences on ports, energy grids, corridors, or telecom chokepoints.
- diplomaticSecurityStance: 1-2 sentences on foreign alignments and institutional security posture.
- keyWatchpoints: array of 3-4 concrete early-warning indicators to monitor.
- analystConfidence: exactly one of "High", "Moderate", "Low".
- confidenceRationale: 1 sentence explaining evidence gaps or corroboration limits.`,
      {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          strategicOutlook: { type: 'string' },
          geopoliticalVulnerabilities: { type: 'array', items: { type: 'string' } },
          criticalInfrastructure: { type: 'string' },
          diplomaticSecurityStance: { type: 'string' },
          keyWatchpoints: { type: 'array', items: { type: 'string' } },
          analystConfidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
          confidenceRationale: { type: 'string' },
        },
        required: [
          'executiveSummary',
          'strategicOutlook',
          'geopoliticalVulnerabilities',
          'criticalInfrastructure',
          'diplomaticSecurityStance',
          'keyWatchpoints',
          'analystConfidence',
          'confidenceRationale',
        ],
      },
      'low',
      30 * 60 * 1000
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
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

  // AI Translation Endpoint
  if (method === 'POST' && pathname === '/api/ai/translate') {
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 15000) : '';
    const targetLanguage = typeof body.targetLanguage === 'string' ? body.targetLanguage.trim().slice(0, 60) : 'English';
    const sourceLanguage = typeof body.sourceLanguage === 'string' ? body.sourceLanguage.trim().slice(0, 60) : 'auto-detect';
    if (!text) {
      return { status: 400, data: { error: 'text is required for translation.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are an institutional intelligence translator. Translate accurately without altering numbers, dates, codenames, or <<<TITLE_SPLIT>>> markers.',
      `Translate the following text from ${sourceLanguage} to ${targetLanguage}. Preserve formatting and any <<<TITLE_SPLIT>>> markers verbatim.\n\nText:\n${text}`,
      {
        type: 'object',
        properties: {
          translatedText: { type: 'string' },
          detectedLanguage: { type: 'string' },
          targetLanguage: { type: 'string' },
        },
        required: ['translatedText', 'detectedLanguage', 'targetLanguage'],
      },
      'minimal',
      15 * 60 * 1000
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Audio Transcription Endpoint
  if (method === 'POST' && pathname === '/api/ai/transcribe') {
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'audio/webm';
    const languageHint = typeof body.languageHint === 'string' ? body.languageHint.trim() : 'auto';
    if (!audioBase64) {
      return { status: 400, data: { error: 'audioBase64 is required.' } };
    }
    const audioClient = getAudioGeminiClient(apiKey || undefined);
    if (!audioClient) {
      return {
        status: 503,
        data: { error: 'Gemini API key not configured. Add GEMINI_API_KEY in Settings > Secrets.' },
      };
    }
    try {
      const interaction = await withTimeout(
        audioClient.interactions.create({
          model: MERIDIAN_AUDIO_MODEL,
          input: [
            {
              type: 'audio',
              data: audioBase64.slice(0, 6_000_000),
              mime_type: mimeType,
            },
            {
              type: 'text',
              text: `Transcribe this spoken briefing accurately (language hint: ${languageHint}). Return only the cleaned transcript text.`,
            },
          ],
          store: false,
        }),
        25000,
        'Audio transcription timed out.'
      );
      const transcript = (interaction.output_text || '').trim();
      return {
        status: 200,
        data: {
          transcript,
          aiModel: MERIDIAN_AUDIO_MODEL,
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    } catch (err) {
      const parsed = extractGeminiError(err);
      return { status: parsed.status, data: { error: parsed.message } };
    }
  }

  // AI Country Parameter Synthesis Endpoint
  if (method === 'POST' && pathname === '/api/ai/parameter-synthesize') {
    const countryName = typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 100) : '';
    const parameterKey = typeof body.parameterKey === 'string' ? body.parameterKey.trim().slice(0, 60) : '';
    const parameterLabel = typeof body.parameterLabel === 'string' ? body.parameterLabel.trim().slice(0, 120) : '';
    const existingNotes = typeof body.existingNotes === 'string' ? body.existingNotes.trim().slice(0, 2000) : '';
    const existingSources = typeof body.existingSources === 'string' ? body.existingSources.trim().slice(0, 1000) : '';
    const overview = typeof body.overview === 'string' ? body.overview.trim().slice(0, 1000) : '';
    if (!countryName || !parameterKey) {
      return { status: 400, data: { error: 'countryName and parameterKey are required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are an intelligence desk analyst generating a draft country dossier parameter entry pending human verification. Never invent specific URLs, dates, or statistics not present in context; mark unverified points as needing primary verification.',
      `Country: ${countryName}
Parameter: ${parameterLabel} (${parameterKey})
Overview: ${overview || 'None'}
Existing Notes: ${existingNotes || 'None'}
Existing Sources: ${existingSources || 'None'}

Produce a concise 2-4 sentence draft synthesis, an honest conservative evidenceClass ("Analytical inference" or "Single-source reporting" unless corroborated), and a suggested source checklist.`,
      {
        type: 'object',
        properties: {
          parameterKey: { type: 'string' },
          notes: { type: 'string' },
          evidenceClass: {
            type: 'string',
            enum: [
              'Verified fact',
              'Multiple-source corroboration',
              'Single-source reporting',
              'Analytical inference',
              'Unverified claim',
              'Hypothesis',
            ],
          },
          sources: { type: 'string' },
        },
        required: ['parameterKey', 'notes', 'evidenceClass', 'sources'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        parameterKey,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Scenario Generation Endpoint
  if (method === 'POST' && pathname === '/api/ai/scenario') {
    const topic = typeof body.topic === 'string' ? body.topic.trim().slice(0, 300) : '';
    const countryName = typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 100) : 'Global';
    const countryContext = typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 6000) : '';
    const horizon = typeof body.horizon === 'string' ? body.horizon.trim().slice(0, 80) : '6-12 Months';
    const existingAssumptions = typeof body.existingAssumptions === 'string' ? body.existingAssumptions.trim().slice(0, 1500) : '';
    if (!topic) {
      return { status: 400, data: { error: 'topic is required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are a strategic foresight analyst drafting competing scenario branches for human review. Ground scenarios strictly in stated context and mark probabilities as rough qualitative bands rather than fabricated telemetry.',
      `Topic: ${topic}\nCountry: ${countryName}\nHorizon: ${horizon}\nAssumptions: ${existingAssumptions || 'None'}\nContext:\n${countryContext || 'Minimal context'}\n\nGenerate 3 distinct scenario branches (Base, Upside/Stabilization, Downside/Shock).`,
      {
        type: 'object',
        properties: {
          overview: { type: 'string' },
          scenarios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                branchType: { type: 'string' },
                horizon: { type: 'string' },
                confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
                probabilityBand: { type: 'string' },
                assumptions: { type: 'array', items: { type: 'string' } },
                projectedOutcomes: { type: 'array', items: { type: 'string' } },
                watchIndicators: { type: 'array', items: { type: 'string' } },
              },
              required: ['title', 'branchType', 'horizon', 'confidence', 'probabilityBand', 'assumptions', 'projectedOutcomes', 'watchIndicators'],
            },
          },
        },
        required: ['overview', 'scenarios'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI What-If Shock Simulation Endpoint
  if (method === 'POST' && pathname === '/api/ai/simulate') {
    const shockPrompt = typeof body.shockPrompt === 'string' ? body.shockPrompt.trim().slice(0, 600) : '';
    const scenario = body.scenario && typeof body.scenario === 'object' ? JSON.stringify(body.scenario).slice(0, 3000) : '{}';
    const countryContext = typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 5000) : '';
    if (!shockPrompt) {
      return { status: 400, data: { error: 'shockPrompt is required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are a red-team scenario stress-tester producing a draft shock simulation pending human review.',
      `Baseline Scenario: ${scenario}\nShock Event: ${shockPrompt}\nCountry Context:\n${countryContext}`,
      {
        type: 'object',
        properties: {
          simulationSummary: { type: 'string' },
          updatedConfidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
          forecastShift: { type: 'string' },
          brokenAssumptions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                assumption: { type: 'string' },
                whyItBreaks: { type: 'string' },
                severity: { type: 'string' },
              },
              required: ['assumption', 'whyItBreaks', 'severity'],
            },
          },
          cascadingEffects: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                order: { type: 'string' },
                domain: { type: 'string' },
                effect: { type: 'string' },
              },
              required: ['order', 'domain', 'effect'],
            },
          },
          recommendedWatchIndicators: { type: 'array', items: { type: 'string' } },
        },
        required: ['simulationSummary', 'updatedConfidence', 'forecastShift', 'brokenAssumptions', 'cascadingEffects', 'recommendedWatchIndicators'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Assumption Stress-Test Endpoint
  if (method === 'POST' && pathname === '/api/ai/assumptions') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : 'Untitled';
    const facts = typeof body.facts === 'string' ? body.facts.trim().slice(0, 3000) : '';
    const existingAssumptions = typeof body.existingAssumptions === 'string' ? body.existingAssumptions.trim().slice(0, 2000) : '';
    const countryContext = typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 4000) : '';
    const result = await runStructuredAi(
      apiKey,
      'You are a structured intelligence methodologist surfacing hidden assumptions, competing hypotheses, and collection questions as an analyst draft.',
      `Title: ${title}\nFacts: ${facts || 'None'}\nAssumptions: ${existingAssumptions || 'None'}\nCountry Context:\n${countryContext}`,
      {
        type: 'object',
        properties: {
          critiqueSummary: { type: 'string' },
          hiddenAssumptions: { type: 'array', items: { type: 'string' } },
          competingExplanations: { type: 'array', items: { type: 'string' } },
          unansweredQuestions: { type: 'array', items: { type: 'string' } },
          suggestedEvidenceClass: {
            type: 'string',
            enum: [
              'Verified fact',
              'Multiple-source corroboration',
              'Single-source reporting',
              'Analytical inference',
              'Unverified claim',
              'Hypothesis',
            ],
          },
        },
        required: ['critiqueSummary', 'hiddenAssumptions', 'competingExplanations', 'unansweredQuestions', 'suggestedEvidenceClass'],
      },
      'minimal'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Matrix Generation Endpoint (SWOT / PESTLE / Risk)
  if (method === 'POST' && pathname === '/api/ai/matrix') {
    const mode = typeof body.mode === 'string' ? body.mode.trim().toLowerCase() : 'swot';
    const countryName = typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 100) : 'Global';
    const countryContext = typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 6000) : '';

    if (mode === 'swot') {
      const result = await runStructuredAi(
        apiKey,
        'You are a strategic country analyst drafting a SWOT matrix pending human review. Rely on provided context and established macro structure without inventing citations.',
        `Country: ${countryName}\nContext:\n${countryContext}\nGenerate 3-4 concrete items for strengths, weaknesses, opportunities, threats.`,
        {
          type: 'object',
          properties: {
            strengths: { type: 'array', items: { type: 'string' } },
            weaknesses: { type: 'array', items: { type: 'string' } },
            opportunities: { type: 'array', items: { type: 'string' } },
            threats: { type: 'array', items: { type: 'string' } },
          },
          required: ['strengths', 'weaknesses', 'opportunities', 'threats'],
        },
        'minimal'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return { status: 200, data: { data: result.data, aiDraft: true, reviewStatus: 'Pending Human Review', generatedAt: formatIstDateTime(new Date()) } };
    }

    if (mode === 'pestle') {
      const result = await runStructuredAi(
        apiKey,
        'You are a strategic country analyst drafting a PESTLE board pending human review.',
        `Country: ${countryName}\nContext:\n${countryContext}\nGenerate 2-3 items per PESTLE pillar: political, economic, social, technological, legal, environmental.`,
        {
          type: 'object',
          properties: {
            political: { type: 'array', items: { type: 'string' } },
            economic: { type: 'array', items: { type: 'string' } },
            social: { type: 'array', items: { type: 'string' } },
            technological: { type: 'array', items: { type: 'string' } },
            legal: { type: 'array', items: { type: 'string' } },
            environmental: { type: 'array', items: { type: 'string' } },
          },
          required: ['political', 'economic', 'social', 'technological', 'legal', 'environmental'],
        },
        'minimal'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return { status: 200, data: { data: result.data, aiDraft: true, reviewStatus: 'Pending Human Review', generatedAt: formatIstDateTime(new Date()) } };
    }

    // Risk dependency matrix
    const result = await runStructuredAi(
      apiKey,
      'You are an international risk and dependency analyst generating draft risk matrix items pending human verification.',
      `Country: ${countryName}\nContext:\n${countryContext}\nGenerate 4 structured dependency/risk entries across Political, Economic, Energy, Trade, Environmental, Maritime domains.`,
      {
        type: 'object',
        properties: {
          risks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                domain: { type: 'string', enum: ['Political', 'Economic', 'Energy', 'Trade', 'Environmental', 'Maritime'] },
                subject: { type: 'string' },
                dependencyOrRisk: { type: 'string' },
                exposure: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
                likelihood: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
                mitigationNote: { type: 'string' },
              },
              required: ['domain', 'subject', 'dependencyOrRisk', 'exposure', 'likelihood', 'mitigationNote'],
            },
          },
        },
        required: ['risks'],
      },
      'minimal'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return { status: 200, data: { data: result.data, aiDraft: true, reviewStatus: 'Pending Human Review', generatedAt: formatIstDateTime(new Date()) } };
  }

  // AI Executive Brief Endpoint (Report Studio)
  if (method === 'POST' && pathname === '/api/ai/executive-brief') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : 'Intelligence Report';
    const sectionsText = typeof body.sectionsText === 'string' ? body.sectionsText.trim().slice(0, 12000) : '';
    const result = await runStructuredAi(
      apiKey,
      'You are a senior editor synthesizing an executive brief draft pending human review. Cite only claims present in the supplied report sections; do not invent statistics or sources.',
      `Report Title: ${title}\nSections:\n${sectionsText}\nProduce keyJudgments (3-4), criticalAssumptions (2-3), shortTermForecast, and watchlistPriorities (3).`,
      {
        type: 'object',
        properties: {
          keyJudgments: { type: 'array', items: { type: 'string' } },
          criticalAssumptions: { type: 'array', items: { type: 'string' } },
          shortTermForecast: { type: 'string' },
          watchlistPriorities: { type: 'array', items: { type: 'string' } },
        },
        required: ['keyJudgments', 'criticalAssumptions', 'shortTermForecast', 'watchlistPriorities'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI ACH Diagnostic Assist Endpoint
  if (method === 'POST' && pathname === '/api/ai/ach-assist') {
    const mode = body.mode === 'evaluate_cells' ? 'evaluate_cells' : 'suggest_rows';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : '';
    const hypotheses = Array.isArray(body.hypotheses) ? body.hypotheses.slice(0, 8) : [];
    const existingRows = Array.isArray(body.existingRows) ? body.existingRows.slice(0, 30) : [];
    const workspaceContext = typeof body.workspaceContext === 'string' ? body.workspaceContext.slice(0, 6000) : '';

    if (mode === 'suggest_rows') {
      const result = await runStructuredAi(
        apiKey,
        'You are a Richards Heuer ACH methodologist. Suggest 3-4 high-diagnosticity evidence rows or absence-of-evidence tests as unverified drafts pending human scoring and source attachment.',
        `Intelligence Question: ${question}\nHypotheses: ${JSON.stringify(hypotheses)}\nExisting Rows: ${JSON.stringify(existingRows)}\nWorkspace Evidence Context:\n${workspaceContext}\n\nReturn suggestedRows with cellScores keyed by hypCode (H1, H2, ...) using CC, C, I, II, N/A.`,
        {
          type: 'object',
          properties: {
            rationale: { type: 'string' },
            suggestedRows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  statement: { type: 'string' },
                  infoType: { type: 'string', enum: ['Statement', 'Report', 'Assumption', 'Absence of Evidence'] },
                  credibility: { type: 'string', enum: ['H', 'M', 'L'] },
                  sourceRef: { type: 'string' },
                  cellScores: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        hypCode: { type: 'string' },
                        score: { type: 'string', enum: ['CC', 'C', 'I', 'II', 'N/A'] },
                      },
                      required: ['hypCode', 'score'],
                    },
                  },
                },
                required: ['statement', 'infoType', 'credibility', 'sourceRef', 'cellScores'],
              },
            },
          },
          required: ['rationale', 'suggestedRows'],
        },
        'low'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return {
        status: 200,
        data: {
          mode,
          ...result.data,
          aiDraft: true,
          reviewStatus: 'Pending Human Review',
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an ACH matrix evaluator scoring consistency (CC/C) vs inconsistency (I/II) for existing evidence rows as a draft pending human verification.',
      `Question: ${question}\nHypotheses: ${JSON.stringify(hypotheses)}\nRows to evaluate:\n${JSON.stringify(existingRows)}`,
      {
        type: 'object',
        properties: {
          rationale: { type: 'string' },
          cellUpdates: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                rowId: { type: 'string' },
                cellScores: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      hypCode: { type: 'string' },
                      score: { type: 'string', enum: ['CC', 'C', 'I', 'II', 'N/A'] },
                    },
                    required: ['hypCode', 'score'],
                  },
                },
              },
              required: ['rowId', 'cellScores'],
            },
          },
        },
        required: ['rationale', 'cellUpdates'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        mode,
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Red-Team Critique Endpoint
  if (method === 'POST' && pathname === '/api/ai/redteam-critique') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
    const conclusion = typeof body.conclusion === 'string' ? body.conclusion.trim().slice(0, 2000) : '';
    const confidence = typeof body.confidence === 'string' ? body.confidence : 'Moderate';
    const probabilityPct = Number(body.probabilityPct) || 50;
    const supportingSummary = typeof body.supportingSummary === 'string' ? body.supportingSummary.slice(0, 3000) : '';
    const contradictorySummary = typeof body.contradictorySummary === 'string' ? body.contradictorySummary.slice(0, 3000) : '';
    const assumptions = Array.isArray(body.assumptions) ? body.assumptions.slice(0, 10) : [];
    const disconfirmingIndicators = Array.isArray(body.disconfirmingIndicators) ? body.disconfirmingIndicators.slice(0, 10) : [];

    const result = await runStructuredAi(
      apiKey,
      'You are an adversarial Red-Team reviewer challenging analytical conclusions for confirmation bias, weak sourcing, and unexamined assumptions. Mark output as an analytical challenge draft.',
      `Title: ${title}\nConclusion (${confidence}, ${probabilityPct}%): ${conclusion}\nSupporting Evidence:\n${supportingSummary || 'None linked'}\nContradictory Evidence:\n${contradictorySummary || 'None linked'}\nAssumptions: ${JSON.stringify(assumptions)}\nDisconfirming Indicators: ${JSON.stringify(disconfirmingIndicators)}`,
      {
        type: 'object',
        properties: {
          critique: { type: 'string' },
          weakestAssumption: { type: 'string' },
          alternativeHypothesis: { type: 'string' },
          disconfirmingTrigger: { type: 'string' },
          suggestedAssumptions: { type: 'array', items: { type: 'string' } },
          suggestedDisconfirmingIndicators: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'critique',
          'weakestAssumption',
          'alternativeHypothesis',
          'disconfirmingTrigger',
          'suggestedAssumptions',
          'suggestedDisconfirmingIndicators',
        ],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Generic Form Autofill Endpoint
  if (method === 'POST' && pathname === '/api/ai/autofill') {
    const kind = typeof body.kind === 'string' ? body.kind.trim() : 'research';
    const promptText = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
    const context = typeof body.context === 'string' ? body.context.trim().slice(0, 4000) : '';
    if (!promptText) {
      return { status: 400, data: { error: 'prompt is required for autofill.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an intelligence desk structuring assistant. Convert the user prompt into clean draft fields pending human verification. Never fabricate specific URLs, statistics, or verified publication citations not implied in context; leave unverified fields marked "Needs verification".',
      `Target Form Kind: "${kind}"
User Prompt: ${promptText}
Workspace Context: ${context || 'None'}

Return JSON object with "fieldsJson" as a JSON-stringified object containing appropriate draft fields for kind "${kind}":
- if kind="case": { title, region, priority ("High"|"Elevated"|"Routine"), summary }
- if kind="country": { name, isoCode, region, capital, lat, lng, overview }
- if kind="research": { title, projectTag, itemType, evidenceClass, facts, assumptions, competingExplanations: string[], unansweredQuestion, sourceUrl: "", citationAuthor: "AI Draft — Verify Source", citationYear: "2026", tags: string[] }
- if kind="timeline": { date, title, category, description, evidenceClass, sourceRef }
- if kind="humint": { codename, roleDescription, reliability, credibility, debriefSummary, handlingNotes, corroborationStatus }
- if kind="ach": { title, question, hypotheses: [{ label, priorPct }], starterRows: [{ statement, infoType, credibility, sourceRef, cellScores: string[] }] }
- if kind="ach_row": { statement, infoType, credibility, sourceRef }
- if kind="conclusion": { title, conclusion, confidence, probabilityPct, assumptions: string[], disconfirmingIndicators: string[] }
- if kind="evidence_link": { label, sourceType, evidenceClass, reliability, dateStr, sourceRef, independentGroup }
- if kind="backtest": { question, horizon, predictedPct, rangeLow, rangeHigh }
- if kind="warning": { title, indicator, category, severity, changeNote, previousBaseline, currentReading, sourceReported, sourceReliability }
- if kind="entity": { name, type, notes }
- if kind="link": { fromName, toName, relationship, confidence, source, explanation }
- if kind="geoint_pin": { title, category, lat, lng, notes, confidence }
- if kind="club_member": { displayName, designation, unit, clubTier, bio, specialties: string[] }`,
      {
        type: 'object',
        properties: {
          fieldsJson: { type: 'string' },
        },
        required: ['fieldsJson'],
      },
      'minimal'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    let parsedFields: Record<string, unknown> = {};
    try {
      const rawFields = JSON.parse(String(result.data.fieldsJson || '{}'));
      if (rawFields && typeof rawFields === 'object' && !Array.isArray(rawFields)) {
        parsedFields = rawFields as Record<string, unknown>;
      }
    } catch {
      parsedFields = {};
    }
    return {
      status: 200,
      data: {
        kind,
        fields: parsedFields,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // AI Directorate Specialist Role Endpoint
  if (method === 'POST' && pathname === '/api/ai/directorate') {
    const roleId = typeof body.roleId === 'string' ? body.roleId : 'strategic';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 800) : '';
    const scopeLabel = typeof body.scopeLabel === 'string' ? body.scopeLabel.trim().slice(0, 200) : 'Workspace';
    const evidenceContext = typeof body.evidenceContext === 'string' ? body.evidenceContext.trim().slice(0, 22000) : '';
    if (!question) {
      return { status: 400, data: { error: 'question is required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      `You are the Meridian Desk ${roleId} Directorate officer generating an AI draft assessment pending human review. Cite ONLY refIds and titles explicitly appearing in Evidence Context. Do not invent citations or evidence IDs.`,
      `Role: ${roleId}\nScope: ${scopeLabel}\nQuestion: ${question}\nEvidence Context:\n${evidenceContext || 'No workspace records in scope — clearly note collection gaps.'}`,
      {
        type: 'object',
        properties: {
          roleLabel: { type: 'string' },
          summary: { type: 'string' },
          confidenceRating: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
          findings: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                heading: { type: 'string' },
                detail: { type: 'string' },
                confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
              },
              required: ['heading', 'detail', 'confidence'],
            },
          },
          citations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                refId: { type: 'string' },
                refType: { type: 'string' },
                title: { type: 'string' },
                evidenceNote: { type: 'string' },
              },
              required: ['refId', 'refType', 'title', 'evidenceNote'],
            },
          },
          gapsAndUncertainties: { type: 'array', items: { type: 'string' } },
          recommendedActions: { type: 'array', items: { type: 'string' } },
        },
        required: ['roleLabel', 'summary', 'confidenceRating', 'findings', 'citations', 'gapsAndUncertainties', 'recommendedActions'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        roleId,
        scopeLabel,
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // Grounded Research Archive Q&A Endpoint
  if (method === 'POST' && pathname === '/api/intel/ask') {
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1000) : '';
    const documentsContext = typeof body.documentsContext === 'string' ? body.documentsContext.trim().slice(0, 24000) : '';
    if (!question) {
      return { status: 400, data: { error: 'question is required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are an evidence-grounded research assistant. Answer strictly using the supplied workspace records. Explicitly identify gaps where evidence is missing; never invent external citations.',
      `Question: ${question}\nWorkspace Records:\n${documentsContext || 'No documents provided.'}`,
      {
        type: 'object',
        properties: {
          answer: { type: 'string' },
        },
        required: ['answer'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        answer: `[AI Draft — Pending Human Review] ${String(result.data.answer || '')}`,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // OSINT/HUMINT Raw Note Synthesis Endpoint
  if (method === 'POST' && pathname === '/api/intel/brief') {
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 16000) : '';
    const caseContext = typeof body.caseContext === 'string' ? body.caseContext.trim().slice(0, 500) : '';
    if (notes.length < 20) {
      return { status: 400, data: { error: 'At least 20 characters of raw notes are required.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You are an OSINT/HUMINT intelligence synthesizer creating a draft brief pending human review. Extract entities, timelines, contradictions, gaps, and Admiralty verification recommendations strictly from the supplied text.',
      `Case Context: ${caseContext || 'General'}\nRaw Notes:\n${notes}`,
      {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          keyEntities: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string' },
                role: { type: 'string' },
              },
              required: ['name', 'type', 'role'],
            },
          },
          timeline: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                dateOrTime: { type: 'string' },
                event: { type: 'string' },
              },
              required: ['dateOrTime', 'event'],
            },
          },
          contradictionsAndGaps: { type: 'array', items: { type: 'string' } },
          recommendedNextSteps: { type: 'array', items: { type: 'string' } },
          suggestedAdmiraltyNotes: { type: 'string' },
        },
        required: [
          'executiveSummary',
          'keyEntities',
          'timeline',
          'contradictionsAndGaps',
          'recommendedNextSteps',
          'suggestedAdmiraltyNotes',
        ],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        analysis: result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // Deep Semantic Search Over Archive Items
  if (method === 'POST' && pathname === '/api/ai/semantic-search') {
    const queryStr = typeof body.query === 'string' ? body.query.trim().slice(0, 400) : '';
    const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
    if (queryStr.length < 3) {
      return { status: 400, data: { error: 'query must be at least 3 characters.' } };
    }
    const result = await runStructuredAi(
      apiKey,
      'You rank supplied research records by conceptual relevance to the query. Only return itemId values present in the input.',
      `Query: ${queryStr}\nRecords:\n${JSON.stringify(items).slice(0, 18000)}`,
      {
        type: 'object',
        properties: {
          results: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                itemId: { type: 'string' },
                title: { type: 'string' },
                relevanceScore: { type: 'number' },
                passage: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['itemId', 'title', 'relevanceScore', 'passage', 'reason'],
            },
          },
        },
        required: ['results'],
      },
      'minimal'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // Document / Multimodal File Ingestion & Extraction Endpoint
  if (method === 'POST' && pathname === '/api/ai/ingest-document') {
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : 'Document';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : 'text/plain';
    const textContent = typeof body.textContent === 'string' ? body.textContent.trim().slice(0, 26000) : '';
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';

    if (!textContent && !fileBase64) {
      return { status: 400, data: { error: 'textContent or fileBase64 is required.' } };
    }

    if (fileBase64 && !textContent) {
      const multimodalClient = getGeminiClient(apiKey || undefined);
      if (!multimodalClient) {
        return {
          status: 503,
          data: { error: 'Gemini API key not configured. Add GEMINI_API_KEY in Settings > Secrets.' },
        };
      }
      try {
        const blockType = mimeType.startsWith('image/')
          ? 'image'
          : mimeType.startsWith('audio/')
          ? 'audio'
          : mimeType.startsWith('video/')
          ? 'video'
          : 'document';
        let interaction: { output_text?: string } | null = null;
        let lastDocErr: unknown = null;
        for (const candidateModel of getOrderedAiModels()) {
          try {
            interaction = await withTimeout(
              multimodalClient.interactions.create({
                model: candidateModel,
                input: [
                  {
                    type: blockType,
                    data: fileBase64.slice(0, 6_000_000),
                    mime_type: mimeType,
                  },
                  {
                    type: 'text',
                    text: `Extract structured intelligence metadata from this uploaded file ("${fileName}"). Never invent facts not visible in the document.`,
                  },
                ],
                system_instruction:
                  'You extract structured intelligence records from uploaded documents and imagery as a draft pending human verification. Return strict JSON matching the schema.',
                generation_config: {
                  thinking_level: normalizeThinkingForModel(candidateModel, 'low'),
                },
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      extractedText: { type: 'string' },
                      summaryFacts: { type: 'string' },
                      assumptions: { type: 'string' },
                      entities: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: { name: { type: 'string' }, type: { type: 'string' } },
                          required: ['name', 'type'],
                        },
                      },
                      dates: { type: 'array', items: { type: 'string' } },
                      locations: { type: 'array', items: { type: 'string' } },
                      tables: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            title: { type: 'string' },
                            headers: { type: 'array', items: { type: 'string' } },
                            rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                          },
                          required: ['title', 'headers', 'rows'],
                        },
                      },
                      tags: { type: 'array', items: { type: 'string' } },
                      suggestedEvidenceClass: { type: 'string' },
                    },
                    required: ['title', 'extractedText', 'summaryFacts'],
                  },
                },
                store: false,
              }),
              28000,
              'Document extraction timed out.'
            );
            break;
          } catch (docErr) {
            lastDocErr = docErr;
            recordAiModelError(candidateModel, docErr instanceof Error ? docErr.message : String(docErr));
          }
        }
        if (!interaction) throw lastDocErr || new Error('Document extraction failed.');
        const parsed = JSON.parse((interaction.output_text || '{}').trim() || '{}') as Record<string, unknown>;
        return {
          status: 200,
          data: {
            title: fileName,
            extractedText: '',
            summaryFacts: '',
            assumptions: '',
            entities: [],
            dates: [],
            locations: [],
            tables: [],
            tags: ['ingested'],
            suggestedEvidenceClass: 'Single-source reporting',
            ...parsed,
            aiModel: MERIDIAN_AI_MODEL,
            aiDraft: true,
            reviewStatus: 'Pending Human Review',
            generatedAt: formatIstDateTime(new Date()),
          },
        };
      } catch (err) {
        const parsedErr = extractGeminiError(err);
        return { status: parsedErr.status, data: { error: parsedErr.message } };
      }
    }

    const result = await runStructuredAi(
      apiKey,
      'You extract structured intelligence records from uploaded documents as a draft pending human verification. Do not invent citations, dates, or entities absent from the text.',
      `File Name: ${fileName}\nContent:\n${textContent}`,
      {
        type: 'object',
        properties: {
          title: { type: 'string' },
          extractedText: { type: 'string' },
          summaryFacts: { type: 'string' },
          assumptions: { type: 'string' },
          entities: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, type: { type: 'string' } },
              required: ['name', 'type'],
            },
          },
          dates: { type: 'array', items: { type: 'string' } },
          locations: { type: 'array', items: { type: 'string' } },
          tables: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                headers: { type: 'array', items: { type: 'string' } },
                rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
              },
              required: ['title', 'headers', 'rows'],
            },
          },
          tags: { type: 'array', items: { type: 'string' } },
          suggestedEvidenceClass: {
            type: 'string',
            enum: [
              'Verified fact',
              'Multiple-source corroboration',
              'Single-source reporting',
              'Analytical inference',
              'Unverified claim',
              'Hypothesis',
            ],
          },
        },
        required: [
          'title',
          'extractedText',
          'summaryFacts',
          'assumptions',
          'entities',
          'dates',
          'locations',
          'tables',
          'tags',
          'suggestedEvidenceClass',
        ],
      },
      'minimal'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // Unified Intelligence Investigation Engine AI Draft Assist
  if (method === 'POST' && pathname === '/api/ai/investigation-assist') {
    const mode = typeof body.mode === 'string' ? body.mode.trim() : 'requirements';
    const intelligenceQuestion = typeof body.intelligenceQuestion === 'string' ? body.intelligenceQuestion.trim().slice(0, 600) : '';
    const scopeNote = typeof body.scopeNote === 'string' ? body.scopeNote.trim().slice(0, 400) : '';
    const evidenceSummary = typeof body.evidenceSummary === 'string' ? body.evidenceSummary.trim().slice(0, 14000) : '';

    if (!intelligenceQuestion) {
      return { status: 400, data: { error: 'intelligenceQuestion is required.' } };
    }

    const baseGovernance =
      'You are an intelligence methodology assistant producing an AI DRAFT PENDING HUMAN REVIEW. Never fabricate citations, URLs, dates, or source reliability grades not explicitly present in the supplied evidence. Reference only provided evidence IDs where linking.';

    if (mode === 'requirements') {
      const result = await runStructuredAi(
        apiKey,
        baseGovernance,
        `Intelligence Question: ${intelligenceQuestion}\nScope: ${scopeNote}\nCollected Evidence:\n${evidenceSummary || 'None yet'}\nPropose 4 prioritized Information Requirements (PIR / IR) and open collection gaps.`,
        {
          type: 'object',
          properties: {
            requirements: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  question: { type: 'string' },
                  priority: { type: 'string', enum: ['PIR', 'IR'] },
                  domain: { type: 'string' },
                  rationale: { type: 'string' },
                  gapNote: { type: 'string' },
                },
                required: ['question', 'priority', 'domain', 'rationale', 'gapNote'],
              },
            },
          },
          required: ['requirements'],
        },
        'low'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return {
        status: 200,
        data: {
          mode,
          result: result.data,
          aiDraft: true,
          reviewStatus: 'Pending Human Review',
          aiModel: 'gemini-helium',
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    }

    if (mode === 'causal') {
      const result = await runStructuredAi(
        apiKey,
        baseGovernance,
        `Intelligence Question: ${intelligenceQuestion}\nScope: ${scopeNote}\nEvidence:\n${evidenceSummary || 'Limited evidence'}\nDraft a structured causal graph: nodes (role: Driver | Mechanism | Condition | Outcome | Confounder) and directed edges referencing supplied evidenceIds when grounded, or isAssumed=true when inferred.`,
        {
          type: 'object',
          properties: {
            nodes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  tempKey: { type: 'string' },
                  label: { type: 'string' },
                  role: { type: 'string', enum: ['Driver', 'Mechanism', 'Condition', 'Outcome', 'Confounder'] },
                  domain: { type: 'string' },
                  confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
                },
                required: ['tempKey', 'label', 'role', 'domain', 'confidence'],
              },
            },
            edges: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  fromKey: { type: 'string' },
                  toKey: { type: 'string' },
                  polarity: { type: 'string', enum: ['+', '-'] },
                  strength: { type: 'string', enum: ['Direct', 'Indirect', 'Moderating'] },
                  mechanism: { type: 'string' },
                  lagHorizon: { type: 'string' },
                  evidenceIds: { type: 'array', items: { type: 'string' } },
                  isAssumed: { type: 'boolean' },
                },
                required: ['fromKey', 'toKey', 'polarity', 'strength', 'mechanism', 'evidenceIds', 'isAssumed'],
              },
            },
          },
          required: ['nodes', 'edges'],
        },
        'low'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return {
        status: 200,
        data: {
          mode,
          result: result.data,
          aiDraft: true,
          reviewStatus: 'Pending Human Review',
          aiModel: 'gemini-helium',
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    }

    if (mode === 'contradictions_gaps') {
      const result = await runStructuredAi(
        apiKey,
        baseGovernance,
        `Intelligence Question: ${intelligenceQuestion}\nEvidence Pool:\n${evidenceSummary || 'None'}\nIdentify genuine cross-source contradictions, single-source bottlenecks, and critical information gaps.`,
        {
          type: 'object',
          properties: {
            contradictions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  kind: { type: 'string', enum: ['Cross-Source Conflict', 'Credibility Mismatch', 'Temporal Divergence', 'Analytical Challenge'] },
                  severity: { type: 'string', enum: ['High', 'Moderate'] },
                  description: { type: 'string' },
                  linkedEvidenceIds: { type: 'array', items: { type: 'string' } },
                },
                required: ['kind', 'severity', 'description', 'linkedEvidenceIds'],
              },
            },
            gaps: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  description: { type: 'string' },
                  domain: { type: 'string' },
                  severity: { type: 'string', enum: ['Critical', 'Moderate', 'Minor'] },
                  collectionPlan: { type: 'string' },
                },
                required: ['description', 'domain', 'severity', 'collectionPlan'],
              },
            },
          },
          required: ['contradictions', 'gaps'],
        },
        'low'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return {
        status: 200,
        data: {
          mode,
          result: result.data,
          aiDraft: true,
          reviewStatus: 'Pending Human Review',
          aiModel: 'gemini-helium',
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    }

    if (mode === 'indicators') {
      const result = await runStructuredAi(
        apiKey,
        baseGovernance,
        `Intelligence Question: ${intelligenceQuestion}\nEvidence:\n${evidenceSummary}\nPropose 4 observable Confirming and Disconfirming indicators / warning signposts with clear observable thresholds.`,
        {
          type: 'object',
          properties: {
            indicators: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  domain: {
                    type: 'string',
                    enum: [
                      'Economic deterioration',
                      'Trade flow shift',
                      'Natural disaster',
                      'Political development',
                      'Energy disruption',
                      'Maritime disruption',
                      'Government policy change',
                      'Diplomatic tension',
                    ],
                  },
                  polarity: { type: 'string', enum: ['Confirming', 'Disconfirming'] },
                  threshold: { type: 'string' },
                  baseline: { type: 'string' },
                  linkedHypothesisCode: { type: 'string' },
                },
                required: ['title', 'domain', 'polarity', 'threshold', 'baseline'],
              },
            },
          },
          required: ['indicators'],
        },
        'minimal'
      );
      if (!result.ok) return { status: result.status, data: { error: result.error } };
      return {
        status: 200,
        data: {
          mode,
          result: result.data,
          aiDraft: true,
          reviewStatus: 'Pending Human Review',
          aiModel: 'gemini-helium',
          generatedAt: formatIstDateTime(new Date()),
        },
      };
    }

    // Default / 'executive_brief'
    const result = await runStructuredAi(
      apiKey,
      baseGovernance,
      `Intelligence Question: ${intelligenceQuestion}\nScope: ${scopeNote}\nCollected Evidence & Gaps:\n${evidenceSummary || 'Minimal evidence'}\nDraft an analystJudgment, executiveBriefSummary, keystoneAssumptions (2-3), and alternativeHypotheses (H1, H2, H3 labels) citing ONLY supplied evidence IDs where appropriate.`,
      {
        type: 'object',
        properties: {
          analystJudgment: { type: 'string' },
          executiveBriefSummary: { type: 'string' },
          recommendedConfidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
          keystoneAssumptions: { type: 'array', items: { type: 'string' } },
          alternativeHypotheses: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                label: { type: 'string' },
              },
              required: ['code', 'label'],
            },
          },
        },
        required: ['analystJudgment', 'executiveBriefSummary', 'recommendedConfidence', 'keystoneAssumptions', 'alternativeHypotheses'],
      },
      'low'
    );
    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        mode,
        result: result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // =========================================================================
  // OSINT CENTRE — LAWFUL PUBLIC-SOURCE DISCOVERY, ROBOTS-COMPLIANT FETCH & AI PROCESSING
  // =========================================================================
  if (method === 'POST' && pathname === '/api/osint/discover') {
    const queryStr = String(body.query || '').trim();
    const providerId = String(body.providerId || 'all').trim();
    const countryName = String(body.countryName || '').trim();
    const limit = Math.min(Math.max(Number(body.limit) || 6, 1), 10);

    if (queryStr.length < 2) {
      return { status: 400, data: { error: 'Enter a search query (at least 2 characters) to search public repositories.' } };
    }

    const searchQuery = countryName && !queryStr.toLowerCase().includes(countryName.toLowerCase())
      ? `${queryStr} ${countryName}`
      : queryStr;

    interface DiscoveredHit {
      title: string;
      sourceUrl: string;
      canonicalUrl: string;
      sourceName: string;
      sourceType: PublicOsintSourceType;
      sourceLayer: SourceOriginLayer;
      publishedAt: string;
      snippet: string;
      language: string;
      providerId: string;
      complianceNote: string;
    }

    const queryProvider = async (
      pid: string
    ): Promise<{ hits: DiscoveredHit[]; warning?: string; statusCode?: number }> => {
      try {
        if (pid === 'federal_register') {
          const url = `https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=${encodeURIComponent(searchQuery)}&per_page=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7000, 'Federal Register timeout');
          if (!resp.ok) return { hits: [], warning: `Federal Register returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            results?: Array<{
              title?: string;
              html_url?: string;
              publication_date?: string;
              abstract?: string;
              agencies?: Array<{ name?: string }>;
            }>;
          };
          const hits: DiscoveredHit[] = (json.results ?? [])
            .filter((r) => r.title && r.html_url)
            .map((r) => ({
              title: String(r.title),
              sourceUrl: String(r.html_url),
              canonicalUrl: canonicalizeOsintUrl(String(r.html_url)),
              sourceName: r.agencies?.[0]?.name ? `US Federal Register (${r.agencies[0].name})` : 'US Federal Register',
              sourceType: 'Government Website',
              sourceLayer: 'Primary Source',
              publishedAt: normalizeIsoOrDate(r.publication_date || ''),
              snippet: (r.abstract || r.title || '').slice(0, 420),
              language: 'en',
              providerId: 'federal_register',
              complianceNote: 'Official US Government public API (Federal Register).',
            }));
          return { hits };
        }

        if (pid === 'gov_uk') {
          const url = `https://www.gov.uk/api/search.json?q=${encodeURIComponent(searchQuery)}&count=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7000, 'GOV.UK API timeout');
          if (!resp.ok) return { hits: [], warning: `GOV.UK returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            results?: Array<{
              title?: string;
              link?: string;
              public_timestamp?: string;
              description?: string;
              organisations?: Array<{ title?: string }>;
            }>;
          };
          const hits: DiscoveredHit[] = (json.results ?? [])
            .filter((r) => r.title && r.link)
            .map((r) => {
              const fullUrl = r.link!.startsWith('http') ? r.link! : `https://www.gov.uk${r.link}`;
              return {
                title: String(r.title),
                sourceUrl: fullUrl,
                canonicalUrl: canonicalizeOsintUrl(fullUrl),
                sourceName: r.organisations?.[0]?.title ? `GOV.UK (${r.organisations[0].title})` : 'GOV.UK',
                sourceType: 'Government Website',
                sourceLayer: 'Primary Source',
                publishedAt: normalizeIsoOrDate(r.public_timestamp || ''),
                snippet: (r.description || r.title || '').slice(0, 420),
                language: 'en',
                providerId: 'gov_uk',
                complianceNote: 'UK Open Government Licence (OGL v3) public Search API.',
              };
            });
          return { hits };
        }

        if (pid === 'worldbank_docs') {
          const url = `https://search.worldbank.org/api/v2/wds?format=json&qterm=${encodeURIComponent(searchQuery)}&rows=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7500, 'World Bank Documents timeout');
          if (!resp.ok) return { hits: [], warning: `World Bank Documents returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            documents?: Record<
              string,
              {
                display_title?: string;
                url?: string;
                pdfurl?: string;
                docdt?: string;
                abstracts?: { cdata?: string };
                docty?: string;
              }
            >;
          };
          const docs = Object.entries(json.documents ?? {})
            .filter(([k, v]) => k !== 'facets' && v && typeof v === 'object' && v.display_title && (v.url || v.pdfurl))
            .map(([, v]) => {
              const rawUrl = String(v.url || v.pdfurl);
              const cleanUrl = rawUrl.startsWith('http://') ? rawUrl.replace(/^http:\/\//i, 'https://') : rawUrl;
              return {
                title: String(v.display_title),
                sourceUrl: cleanUrl,
                canonicalUrl: canonicalizeOsintUrl(cleanUrl),
                sourceName: `World Bank (${v.docty || 'Documents & Reports'})`,
                sourceType: 'International Organization' as PublicOsintSourceType,
                sourceLayer: 'Primary Source' as SourceOriginLayer,
                publishedAt: normalizeIsoOrDate(v.docdt || ''),
                snippet: (v.abstracts?.cdata || v.display_title || '').slice(0, 420),
                language: 'en',
                providerId: 'worldbank_docs',
                complianceNote: 'World Bank Open Data & Documents API (CC BY 4.0).',
              };
            });
          return { hits: docs };
        }

        if (pid === 'openalex') {
          const url = `https://api.openalex.org/works?search=${encodeURIComponent(searchQuery)}&per-page=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7000, 'OpenAlex timeout');
          if (!resp.ok) return { hits: [], warning: `OpenAlex returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            results?: Array<{
              id?: string;
              doi?: string;
              title?: string;
              publication_date?: string;
              language?: string;
              primary_location?: { source?: { display_name?: string }; landing_page_url?: string };
            }>;
          };
          const hits: DiscoveredHit[] = (json.results ?? [])
            .filter((w) => w.title && (w.primary_location?.landing_page_url || w.doi || w.id))
            .map((w) => {
              const rawUrl = String(w.primary_location?.landing_page_url || w.doi || w.id);
              const venue = w.primary_location?.source?.display_name || 'OpenAlex Scholarly Index';
              return {
                title: String(w.title),
                sourceUrl: rawUrl,
                canonicalUrl: canonicalizeOsintUrl(rawUrl),
                sourceName: venue,
                sourceType: 'Academic Publication',
                sourceLayer: 'Secondary Reporting',
                publishedAt: normalizeIsoOrDate(w.publication_date || ''),
                snippet: `${w.title} — Published in ${venue}.`,
                language: w.language || 'en',
                providerId: 'openalex',
                complianceNote: 'OpenAlex CC0 public academic metadata index.',
              };
            });
          return { hits };
        }

        if (pid === 'crossref') {
          const url = `https://api.crossref.org/works?query=${encodeURIComponent(searchQuery)}&rows=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7500, 'Crossref timeout');
          if (!resp.ok) return { hits: [], warning: `Crossref returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            message?: {
              items?: Array<{
                title?: string[];
                URL?: string;
                publisher?: string;
                'container-title'?: string[];
                created?: { 'date-time'?: string };
              }>;
            };
          };
          const hits: DiscoveredHit[] = (json.message?.items ?? [])
            .filter((it) => it.title?.[0] && it.URL)
            .map((it) => ({
              title: String(it.title![0]),
              sourceUrl: String(it.URL),
              canonicalUrl: canonicalizeOsintUrl(String(it.URL)),
              sourceName: it['container-title']?.[0] || it.publisher || 'Crossref DOI Registry',
              sourceType: 'Academic Publication',
              sourceLayer: 'Secondary Reporting',
              publishedAt: normalizeIsoOrDate(it.created?.['date-time'] || ''),
              snippet: `${it.title![0]} (${it.publisher || 'Academic Publisher'})`,
              language: 'en',
              providerId: 'crossref',
              complianceNote: 'Crossref public bibliographic API.',
            }));
          return { hits };
        }

        if (pid === 'gleif') {
          const url = `https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=${encodeURIComponent(queryStr)}&page%5Bsize%5D=${limit}`;
          const resp = await withTimeout(fetch(url, { headers }), 7000, 'GLEIF LEI timeout');
          if (!resp.ok) return { hits: [], warning: `GLEIF returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            data?: Array<{
              id?: string;
              attributes?: {
                lei?: string;
                entity?: {
                  legalName?: { name?: string };
                  jurisdiction?: string;
                  status?: string;
                  legalAddress?: { city?: string; country?: string };
                };
                registration?: { initialRegistrationDate?: string };
              };
            }>;
          };
          const hits: DiscoveredHit[] = (json.data ?? [])
            .filter((d) => d.id && d.attributes?.entity?.legalName?.name)
            .map((d) => {
              const ent = d.attributes!.entity!;
              const lei = d.attributes!.lei || d.id!;
              const profileUrl = `https://search.gleif.org/#/record/${encodeURIComponent(lei)}`;
              return {
                title: `${ent.legalName!.name} (LEI ${lei})`,
                sourceUrl: profileUrl,
                canonicalUrl: profileUrl,
                sourceName: 'GLEIF Global LEI Registry',
                sourceType: 'Corporate Disclosure',
                sourceLayer: 'Primary Source',
                publishedAt: normalizeIsoOrDate(d.attributes?.registration?.initialRegistrationDate || ''),
                snippet: `Legal entity status: ${ent.status || 'Active'} · Jurisdiction: ${ent.jurisdiction || ent.legalAddress?.country || 'Unrecorded'} · City: ${ent.legalAddress?.city || 'Unrecorded'}.`,
                language: 'en',
                providerId: 'gleif',
                complianceNote: 'GLEIF CC0 official public Legal Entity Identifier database.',
              };
            });
          return { hits };
        }

        if (pid === 'gdelt') {
          const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(searchQuery)}&mode=artlist&maxrecords=${limit}&format=json`;
          const resp = await withTimeout(fetch(url, { headers }), 7000, 'GDELT timeout');
          if (!resp.ok) return { hits: [], warning: `GDELT returned HTTP ${resp.status}`, statusCode: resp.status };
          const json = (await resp.json()) as {
            articles?: Array<{
              title?: string;
              url?: string;
              domain?: string;
              seendate?: string;
              language?: string;
              sourcecountry?: string;
            }>;
          };
          const hits: DiscoveredHit[] = (json.articles ?? [])
            .filter((a) => a.title && a.url)
            .map((a) => {
              const rawSeen = a.seendate || '';
              const seenIso = /^\d{8}/.test(rawSeen)
                ? `${rawSeen.slice(0, 4)}-${rawSeen.slice(4, 6)}-${rawSeen.slice(6, 8)}`
                : '';
              return {
                title: String(a.title),
                sourceUrl: String(a.url),
                canonicalUrl: canonicalizeOsintUrl(String(a.url)),
                sourceName: a.domain || 'GDELT News Index',
                sourceType: 'Public News Feed',
                sourceLayer: 'Secondary Reporting',
                publishedAt: seenIso,
                snippet: `Public reporting indexed via GDELT (${a.sourcecountry || 'Global'}, ${a.language || 'English'}).`,
                language: a.language || 'en',
                providerId: 'gdelt',
                complianceNote: 'GDELT Project open media index; inspect primary provenance before citing.',
              };
            });
          return { hits };
        }

        return { hits: [], warning: `Unsupported discovery provider "${pid}".`, statusCode: 400 };
      } catch (err) {
        return {
          hits: [],
          warning: `${pid}: ${err instanceof Error ? err.message : 'Upstream endpoint unavailable'}`,
          statusCode: 502,
        };
      }
    };

    const targetProviders =
      providerId === 'all'
        ? ['federal_register', 'gov_uk', 'worldbank_docs', 'openalex']
        : [providerId];

    const settled = await Promise.all(targetProviders.map((pid) => queryProvider(pid)));
    const allHits = settled.flatMap((r) => r.hits);
    const warnings = settled.map((r) => r.warning).filter((w): w is string => Boolean(w));

    if (allHits.length === 0 && warnings.length > 0 && providerId !== 'all') {
      const code = settled[0]?.statusCode || 502;
      return {
        status: code >= 400 && code < 600 ? code : 502,
        data: { error: warnings[0], hits: [], warnings },
      };
    }

    return {
      status: 200,
      data: {
        query: searchQuery,
        providerId,
        hits: allHits,
        warnings,
        collectedAt: formatIstDateTime(new Date()),
      },
    };
  }

  if (method === 'POST' && pathname === '/api/osint/fetch') {
    const rawUrl = String(body.url || '').trim();
    const respectRobots = body.respectRobots !== false;
    const urlCheck = validatePublicHttpUrl(rawUrl);
    if (!urlCheck.ok) {
      return {
        status: 400,
        data: {
          error: urlCheck.reason,
          robotsStatus: 'Noindex / Restricted' as RobotsPolicyStatus,
          processingStatus: 'Policy Blocked',
          gracefulError: true,
        },
      };
    }

    let robotsStatus: RobotsPolicyStatus = 'Unavailable';
    let complianceNote = 'Public HTTP/HTTPS request evaluated.';

    try {
      const robotsUrl = `${urlCheck.url.origin}/robots.txt`;
      const robotsResp = await withTimeout(
        fetch(robotsUrl, { headers, redirect: 'manual' }),
        4500,
        'robots.txt lookup timeout'
      ).catch(() => null);

      if (robotsResp && robotsResp.ok) {
        const robotsText = (await robotsResp.text()).slice(0, 100_000);
        const parsedRules = parseRobotsTxt(robotsText, 'MeridianDesk');
        const pathAndQuery = `${urlCheck.url.pathname}${urlCheck.url.search}`;
        const decision = isPathAllowedByRobots(parsedRules, pathAndQuery);
        if (!decision.allowed && respectRobots) {
          return {
            status: 403,
            data: {
              error: `Target source robots.txt restricts automated collection on "${urlCheck.url.pathname}" (${decision.matchedRule || 'Disallow rule'}).`,
              robotsStatus: 'Noindex / Restricted' as RobotsPolicyStatus,
              processingStatus: 'Policy Blocked',
              matchedRule: decision.matchedRule,
              complianceNote: `Respected ${robotsUrl} (${decision.matchedRule || 'Disallow'}). Use lawful manual review if source terms permit.`,
              gracefulError: true,
            },
          };
        }
        robotsStatus = decision.allowed ? 'Permitted' : 'Disallowed by robots.txt';
        complianceNote = decision.allowed
          ? `robots.txt checked (${parsedRules.matchedAgent}) — permitted.`
          : 'robots.txt warning noted.';
      } else if (robotsResp && (robotsResp.status === 404 || robotsResp.status === 410)) {
        robotsStatus = 'Permitted';
        complianceNote = 'No robots.txt file present; standard public attribution & rate limits applied.';
      } else {
        robotsStatus = 'Unavailable';
        complianceNote = 'robots.txt unavailable; single conservative request issued.';
      }

      // Safe redirect traversal blocking SSRF redirect hops
      let currentUrl = urlCheck.url.toString();
      let pageResp: Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        pageResp = await withTimeout(
          fetch(currentUrl, { headers, redirect: 'manual' }),
          9000,
          'Target source timeout'
        );
        if (pageResp.status >= 300 && pageResp.status < 400) {
          const location = pageResp.headers.get('location');
          if (!location) break;
          const resolved = new URL(location, currentUrl).toString();
          const hopCheck = validatePublicHttpUrl(resolved);
          if (!hopCheck.ok) {
            return {
              status: 400,
              data: {
                error: `Blocked unsafe redirect destination: ${hopCheck.reason}`,
                robotsStatus: 'Noindex / Restricted' as RobotsPolicyStatus,
                processingStatus: 'Policy Blocked',
                gracefulError: true,
              },
            };
          }
          currentUrl = hopCheck.url.toString();
          continue;
        }
        break;
      }

      if (!pageResp) {
        return {
          status: 502,
          data: {
            error: 'No HTTP response received from target source.',
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      if (pageResp.status === 401 || pageResp.status === 403) {
        return {
          status: 403,
          data: {
            error: `Target source denied access (HTTP ${pageResp.status}). Authentication or portal terms required — Meridian will not bypass access controls.`,
            robotsStatus: 'Auth Required' as RobotsPolicyStatus,
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      if (pageResp.status === 429) {
        return {
          status: 429,
          data: {
            error: 'Source rate-limited collection (HTTP 429). Retry later or log manually.',
            robotsStatus,
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      if (!pageResp.ok) {
        return {
          status: 502,
          data: {
            error: `Target source unavailable (HTTP ${pageResp.status}).`,
            robotsStatus,
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      const contentType = (pageResp.headers.get('content-type') || '').toLowerCase();
      if (
        contentType.includes('application/pdf') ||
        contentType.startsWith('image/') ||
        contentType.startsWith('video/') ||
        contentType.startsWith('application/octet-stream')
      ) {
        return {
          status: 415,
          data: {
            error: `Binary content-type "${contentType}" cannot be extracted directly as HTML/RSS text. Download lawfully and log excerpt manually with canonical URL.`,
            robotsStatus,
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      const rawText = (await pageResp.text()).slice(0, 350_000);
      const canonicalUrl = canonicalizeOsintUrl(currentUrl);
      const collectedAt = formatIstDateTime(new Date());

      // Detect RSS/Atom syndication feed first
      const feed = parseRssOrAtomFeed(rawText, currentUrl);
      if (feed.feedType !== 'none' && feed.items.length > 0) {
        return {
          status: 200,
          data: {
            kind: 'feed',
            feedTitle: feed.feedTitle || urlCheck.hostname,
            feedType: feed.feedType,
            sourceUrl: currentUrl,
            canonicalUrl,
            robotsStatus,
            complianceNote: `${complianceNote} Parsed ${feed.items.length} ${feed.feedType.toUpperCase()} items.`,
            collectedAt,
            items: feed.items,
          },
        };
      }

      // JSON open API endpoint response
      if (contentType.includes('application/json') || rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
        const cleanJsonText = rawText.slice(0, 12000);
        return {
          status: 200,
          data: {
            kind: 'document',
            title: urlCheck.hostname + urlCheck.url.pathname,
            author: urlCheck.hostname,
            publishedAt: '',
            language: 'en',
            originalText: cleanJsonText,
            sourceUrl: currentUrl,
            canonicalUrl,
            contentHash: computeContentFingerprint(cleanJsonText),
            robotsStatus,
            complianceNote: `${complianceNote} Extracted JSON response.`,
            collectedAt,
          },
        };
      }

      // HTML document extraction respecting meta robots & paywall notices
      const extracted = extractPlainTextFromHtml(rawText);
      if (extracted.noindexRestricted) {
        return {
          status: 403,
          data: {
            error: 'Target document specifies meta robots noindex/noarchive/noai directives; collection declined.',
            robotsStatus: 'Disallowed by robots.txt' as RobotsPolicyStatus,
            processingStatus: 'Policy Blocked',
            gracefulError: true,
          },
        };
      }
      if (extracted.paywallSuspected) {
        return {
          status: 403,
          data: {
            error: 'Subscription paywall or login wall detected; automated extraction halted without bypassing.',
            robotsStatus: 'Auth Required' as RobotsPolicyStatus,
            processingStatus: 'Policy Blocked',
            gracefulError: true,
          },
        };
      }
      if (extracted.originalText.length < 30) {
        return {
          status: 422,
          data: {
            error: 'No readable public text could be extracted (page may require client-side scripting or portal access).',
            robotsStatus,
            processingStatus: 'Unavailable',
            gracefulError: true,
          },
        };
      }

      return {
        status: 200,
        data: {
          kind: 'document',
          title: extracted.title || urlCheck.hostname,
          author: extracted.author || urlCheck.hostname,
          publishedAt: extracted.publishedAt,
          language: extracted.language,
          originalText: extracted.originalText,
          sourceUrl: currentUrl,
          canonicalUrl,
          contentHash: computeContentFingerprint(extracted.originalText),
          robotsStatus,
          complianceNote,
          collectedAt,
        },
      };
    } catch (err) {
      return {
        status: 502,
        data: {
          error: `Public-source fetch failed: ${err instanceof Error ? err.message : 'Upstream connection unavailable'}`,
          robotsStatus: 'Unavailable' as RobotsPolicyStatus,
          processingStatus: 'Unavailable',
          gracefulError: true,
        },
      };
    }
  }

  if (method === 'POST' && pathname === '/api/osint/extract') {
    const title = String(body.title || '').trim();
    const originalText = String(body.originalText || '').trim().slice(0, 12000);
    const sourceUrl = String(body.sourceUrl || '').trim();
    const publishedAt = String(body.publishedAt || '').trim();

    if (originalText.length < 20) {
      return { status: 400, data: { error: 'At least 20 characters of source text are required for extraction.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an OSINT documentary extraction assistant for Meridian Desk. Extract ONLY entities, dates/events, and language explicitly present in the provided verbatim source text. Never fabricate citations, URLs, statistics, or claims absent from the source text. Keep extracted facts distinct from analyst interpretation.',
      `Document Title: ${title || 'Untitled'}\nSource URL: ${sourceUrl}\nPublication Date: ${publishedAt || 'Unrecorded'}\n\nVerbatim Source Text:\n${originalText}\n\nExtract up to 8 named entities, up to 6 dated/sequence events, detected source language, and a concise analytical interpretation caveat clearly separated from the text.`,
      {
        type: 'object',
        properties: {
          detectedLanguage: { type: 'string' },
          entities: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                type: { type: 'string', enum: ['Person', 'Organization', 'Location', 'Vessel', 'Domain', 'Event'] },
                role: { type: 'string' },
              },
              required: ['name', 'type', 'role'],
            },
          },
          events: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                date: { type: 'string' },
                title: { type: 'string' },
                category: {
                  type: 'string',
                  enum: ['Political', 'Economic', 'Diplomatic', 'Infrastructure', 'Security', 'Environmental'],
                },
                description: { type: 'string' },
                location: { type: 'string' },
              },
              required: ['date', 'title', 'category', 'description'],
            },
          },
          analystDraftInterpretation: { type: 'string' },
        },
        required: ['detectedLanguage', 'entities', 'events', 'analystDraftInterpretation'],
      },
      'low'
    );

    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  if (method === 'POST' && pathname === '/api/osint/translate') {
    const title = String(body.title || '').trim();
    const originalText = String(body.originalText || '').trim().slice(0, 12000);
    const targetLanguage = String(body.targetLanguage || 'English').trim();

    if (originalText.length < 5) {
      return { status: 400, data: { error: 'Source text must be at least 5 characters to translate.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      `You are a faithful intelligence translation assistant. Translate public-source reporting accurately into ${targetLanguage} while preserving proper nouns, dates, figures, and caveats verbatim without embellishing or adding external claims.`,
      `Title: ${title}\nText:\n${originalText}`,
      {
        type: 'object',
        properties: {
          detectedLanguage: { type: 'string' },
          translatedTitle: { type: 'string' },
          translatedText: { type: 'string' },
        },
        required: ['detectedLanguage', 'translatedTitle', 'translatedText'],
      },
      'minimal'
    );

    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        targetLanguage,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  if (method === 'POST' && pathname === '/api/osint/compare') {
    const records = Array.isArray(body.records) ? body.records.slice(0, 6) : [];
    if (records.length < 2) {
      return { status: 400, data: { error: 'Select at least 2 OSINT records to run cross-source comparison.' } };
    }

    const serialized = records
      .map((r: Record<string, unknown>) =>
        `ID: ${r.id} | Layer: ${r.sourceLayer} | Source: ${r.sourceName} | Published: ${r.publishedAt || 'Unrecorded'} | Title: ${r.title}\nText: ${String(r.originalText || '').slice(0, 900)}`
      )
      .join('\n---\n');

    const result = await runStructuredAi(
      apiKey,
      'You are an OSINT cross-source comparison analyst for Meridian Desk. Compare ONLY the supplied public records. Clearly contrast Primary Sources vs Secondary Reporting, highlight factual agreements vs unresolved contradictions/divergences, cite exact supplied IDs, and never fabricate outside data.',
      `Compare these collected public-source records:\n\n${serialized}`,
      {
        type: 'object',
        properties: {
          convergenceSummary: { type: 'string' },
          agreements: { type: 'array', items: { type: 'string' } },
          divergences: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topic: { type: 'string' },
                primaryClaim: { type: 'string' },
                secondaryClaim: { type: 'string' },
                severity: { type: 'string', enum: ['High', 'Moderate'] },
              },
              required: ['topic', 'primaryClaim', 'secondaryClaim', 'severity'],
            },
          },
          corroborationGap: { type: 'string' },
        },
        required: ['convergenceSummary', 'agreements', 'divergences', 'corroborationGap'],
      },
      'low'
    );

    if (!result.ok) return { status: result.status, data: { error: result.error } };
    return {
      status: 200,
      data: {
        ...result.data,
        aiDraft: true,
        reviewStatus: 'Pending Human Review',
        aiModel: 'gemini-helium',
        generatedAt: formatIstDateTime(new Date()),
      },
    };
  }

  // GET /api/geoint/country-stats?iso3=IND — Live World Bank macro-economic & social stats for any country
  if (method === 'GET' && pathname === '/api/geoint/country-stats') {
    const rawIso = String(query.iso3 || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(rawIso)) {
      return { status: 400, data: { error: 'Invalid ISO-3 country code. Expected 3 uppercase letters.' } };
    }

    const cacheKey = `wb-country-stats::${rawIso}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) {
      return { status: 200, data: cached };
    }

    const indicators = [
      { key: 'gdpUsd', code: 'NY.GDP.MKTP.CD' },
      { key: 'gdpPerCapitaUsd', code: 'NY.GDP.PCAP.CD' },
      { key: 'population', code: 'SP.POP.TOTL' },
      { key: 'lifeExpectancyYrs', code: 'SP.DYN.LE00.IN' },
      { key: 'inflationPct', code: 'FP.CPI.TOTL.ZG' },
      { key: 'internetUsersPct', code: 'IT.NET.USER.ZS' },
      { key: 'electricityAccessPct', code: 'EG.ELC.ACCS.ZS' },
      { key: 'unemploymentPct', code: 'SL.UEM.TOTL.ZS' },
      { key: 'literacyPct', code: 'SE.ADT.LITR.ZS' },
    ] as const;

    const results = await Promise.all(
      indicators.map(async (ind) => {
        try {
          const url = `https://api.worldbank.org/v2/country/${rawIso}/indicator/${ind.code}?format=json&mrv=1`;
          const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
          if (!res.ok) return [ind.key, null] as const;
          const json = (await res.json()) as unknown;
          if (!Array.isArray(json) || !Array.isArray(json[1]) || json[1].length === 0) {
            return [ind.key, null] as const;
          }
          const latest = json[1][0] as { value?: number | null; date?: string };
          if (typeof latest?.value !== 'number' || !Number.isFinite(latest.value)) {
            return [ind.key, null] as const;
          }
          return [ind.key, { value: latest.value, year: String(latest.date || '') }] as const;
        } catch {
          return [ind.key, null] as const;
        }
      })
    );

    const payload: Record<string, unknown> = {
      iso3: rawIso,
      fetchedAt: new Date().toISOString(),
      source: 'World Bank Open Data API (v2)',
    };
    for (const [k, v] of results) {
      payload[k] = v;
    }

    setCachedAiJson(cacheKey, payload, 60 * 60 * 1000);
    return { status: 200, data: payload };
  }

  // GET /api/rail/station-board?stationId=ch-zurich-hb — Live station departure/arrival board (no mock live data)
  if (method === 'GET' && pathname === '/api/rail/station-board') {
    const stationId = String(query.stationId || '').trim();
    const station = WORLD_RAIL_STATION_BY_ID[stationId];
    if (!station) {
      return { status: 404, data: { error: `Unknown rail stationId: ${stationId}` } };
    }
    const cacheKey = `rail-board::${stationId}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    const board = await fetchLiveStationBoard(station);
    setCachedAiJson(cacheKey, board as unknown as Record<string, unknown>, board.live ? 45 * 1000 : 5 * 60 * 1000);
    return { status: 200, data: board };
  }

  // GET /api/rail/nearby-stations?lat=28.64&lng=77.22&radiusKm=18 — Real Overpass API OSM all-rail-types discovery
  if (method === 'GET' && pathname === '/api/rail/nearby-stations') {
    const lat = Number(query.lat);
    const lng = Number(query.lng);
    const radiusKm = Number(query.radiusKm || 18);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return { status: 400, data: { error: 'Valid lat (-90..90) and lng (-180..180) query params are required.' } };
    }
    const cacheKey = `rail-osm::${lat.toFixed(2)}::${lng.toFixed(2)}::${Math.round(radiusKm)}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };
    try {
      const result = await fetchNearbyOsmRailStations(lat, lng, radiusKm);
      setCachedAiJson(cacheKey, result, 30 * 60 * 1000);
      return { status: 200, data: result };
    } catch (err) {
      return {
        status: 502,
        data: { error: `Overpass rail query failed: ${err instanceof Error ? err.message : 'network error'}` },
      };
    }
  }

  // GET /api/aviation/airport-board?hubId=egll-lhr — Live ADS-B nearby departures/arrivals/ground + NOAA METAR
  if (method === 'GET' && pathname === '/api/aviation/airport-board') {
    const hubId = String(query.hubId || '').trim();
    const hub = WORLD_AIRLINE_HUB_BY_ID[hubId];
    if (!hub) {
      return { status: 404, data: { error: `Unknown airline hubId: ${hubId}` } };
    }
    const cacheKey = `air-board::${hubId}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    const board = await fetchAirportLiveBoard(hub);
    setCachedAiJson(cacheKey, board as unknown as Record<string, unknown>, board.live ? 30 * 1000 : 2 * 60 * 1000);
    return { status: 200, data: board };
  }

  // GET /api/aviation/nearby-airports?lat=51.47&lng=-0.45&radiusKm=35 — Real Overpass API OSM airports/heliports/airstrips
  if (method === 'GET' && pathname === '/api/aviation/nearby-airports') {
    const lat = Number(query.lat);
    const lng = Number(query.lng);
    const radiusKm = Number(query.radiusKm || 35);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return { status: 400, data: { error: 'Valid lat (-90..90) and lng (-180..180) query params are required.' } };
    }
    const cacheKey = `air-osm::${lat.toFixed(2)}::${lng.toFixed(2)}::${Math.round(radiusKm)}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };
    try {
      const result = await fetchNearbyOsmAirports(lat, lng, radiusKm);
      setCachedAiJson(cacheKey, result as unknown as Record<string, unknown>, 30 * 60 * 1000);
      return { status: 200, data: result };
    } catch (err) {
      return {
        status: 502,
        data: { error: `Overpass aviation query failed: ${err instanceof Error ? err.message : 'network error'}` },
      };
    }
  }

  // GET /api/geoint/world-borders — Free public-domain GeoJSON country boundaries ($0, no API key) for 3D Gotham globe
  if (method === 'GET' && pathname === '/api/geoint/world-borders') {
    const cacheKey = 'geoint-world-borders-v1';
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };
    try {
      const resp = await fetch(
        'https://raw.githubusercontent.com/johan/world.geo.json/master/countries.geo.json',
        {
          headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const geoJson = (await resp.json()) as Record<string, unknown>;
      setCachedAiJson(cacheKey, geoJson, 24 * 60 * 60 * 1000);
      return { status: 200, data: geoJson };
    } catch (err) {
      return {
        status: 502,
        data: { error: `Unable to fetch free world borders GeoJSON: ${err instanceof Error ? err.message : 'network error'}` },
      };
    }
  }

  // GET /api/geoint/osm-buildings?lat=51.95&lng=4.05&radiusM=950 — Real surveyed $0 OpenStreetMap building footprints
  if (method === 'GET' && pathname === '/api/geoint/osm-buildings') {
    const lat = Number(query.lat);
    const lng = Number(query.lng);
    const rawRadius = Number(query.radiusM || 950);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return { status: 400, data: { error: 'Valid lat (-90..90) and lng (-180..180) query params are required.' } };
    }
    const radiusM = Math.max(250, Math.min(1800, Number.isFinite(rawRadius) ? Math.round(rawRadius) : 950));
    const cacheKey = `geoint-osm-bldgs::${lat.toFixed(3)}::${lng.toFixed(3)}::${radiusM}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    const overpassQl = `[out:json][timeout:8];way["building"](around:${radiusM},${lat.toFixed(5)},${lng.toFixed(5)});out geom 260;`;
    try {
      const resp = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'MeridianDesk-GeoResearch/2.0',
        },
        body: `data=${encodeURIComponent(overpassQl)}`,
        signal: AbortSignal.timeout(9000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const rawJson = (await resp.json()) as unknown;
      const buildings = parseOsmOverpassBuildings(rawJson, 260);
      const payload = {
        lat,
        lng,
        radiusM,
        count: buildings.length,
        buildings,
        source: 'OpenStreetMap Overpass API ($0 Surveyed Footprints)',
      };
      setCachedAiJson(cacheKey, payload as unknown as Record<string, unknown>, 15 * 60 * 1000);
      return { status: 200, data: payload };
    } catch {
      return {
        status: 200,
        data: {
          lat,
          lng,
          radiusM,
          count: 0,
          buildings: [],
          source: 'OpenStreetMap Overpass API (unavailable)',
          unavailable: true,
        },
      };
    }
  }

  // GET /api/geoint/gaia-telemetry — $0 High-Density Live Swarm (Global Military + 6 Aviation Hubs ADS-B + 5 CelesTrak Constellations)
  if (method === 'GET' && pathname === '/api/geoint/gaia-telemetry') {
    const cacheKey = 'geoint-gaia-telemetry-v1';
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    const now = new Date();
    const aircraftMap = new Map<
      string,
      {
        id: string;
        callsign: string;
        lat: number;
        lng: number;
        heading: number;
        speedKnots: number;
        altitudeFeet: number;
        military: boolean;
        aircraftType: string;
        registration: string;
        squawk: string;
        source: string;
      }
    >();

    const adsbCorridors = [
      { label: 'Global Military', url: 'https://api.adsb.lol/v2/mil', military: true },
      { label: 'North Europe', url: 'https://api.adsb.lol/v2/lat/51.5/lon/2.0/dist/250', military: false },
      { label: 'US East', url: 'https://api.adsb.lol/v2/lat/40.6/lon/-74.0/dist/250', military: false },
      { label: 'Middle East', url: 'https://api.adsb.lol/v2/lat/25.2/lon/55.3/dist/250', military: false },
      { label: 'South Asia', url: 'https://api.adsb.lol/v2/lat/28.5/lon/77.2/dist/250', military: false },
      { label: 'SE Asia', url: 'https://api.adsb.lol/v2/lat/1.35/lon/103.9/dist/250', military: false },
      { label: 'East Asia', url: 'https://api.adsb.lol/v2/lat/35.5/lon/139.7/dist/250', military: false },
    ];

    const satGroups = [
      { label: 'Space Stations', group: 'stations', limit: 15 },
      { label: 'GPS Ops', group: 'gps-ops', limit: 32 },
      { label: 'Galileo', group: 'galileo', limit: 28 },
      { label: 'Weather / EO', group: 'weather', limit: 45 },
      { label: 'Starlink LEO', group: 'starlink', limit: 110 },
    ];

    const adsbPromise = Promise.all(
      adsbCorridors.map(async (c) => {
        try {
          const resp = await fetch(c.url, {
            headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
            signal: AbortSignal.timeout(7000),
          });
          if (!resp.ok) return [] as Array<{ corridor: typeof c; ac: Record<string, unknown> }>;
          const json = (await resp.json()) as { ac?: Array<Record<string, unknown>> };
          const list = Array.isArray(json?.ac) ? json.ac : [];
          return list.map((ac) => ({ corridor: c, ac }));
        } catch {
          return [];
        }
      })
    );

    const satPromise = Promise.all(
      satGroups.map(async (sg) => {
        try {
          const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(sg.group)}&FORMAT=json`;
          const resp = await fetch(url, {
            headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
            signal: AbortSignal.timeout(8000),
          });
          if (!resp.ok) return [] as Array<{ sg: typeof sg; rec: CelesTrakGpRecord }>;
          const arr = (await resp.json()) as unknown;
          if (!Array.isArray(arr)) return [];
          const out: Array<{ sg: typeof sg; rec: CelesTrakGpRecord }> = [];
          const stride = Math.max(1, Math.floor(arr.length / sg.limit));
          for (let i = 0; i < arr.length && out.length < sg.limit; i += stride) {
            out.push({ sg, rec: arr[i] as CelesTrakGpRecord });
          }
          return out;
        } catch {
          return [];
        }
      })
    );

    const [adsbBatches, satBatches] = await Promise.all([adsbPromise, satPromise]);

    for (const batch of adsbBatches) {
      for (const { corridor, ac } of batch) {
        if (aircraftMap.size >= 1250) break;
        const hex = String(ac.hex || '').trim().toLowerCase();
        const lat = Number(ac.lat);
        const lng = Number(ac.lon);
        if (!hex || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (aircraftMap.has(hex) && !corridor.military) continue;
        const callsign = String(ac.flight || '').trim() || hex.toUpperCase();
        const altRaw = ac.alt_baro === 'ground' ? 0 : Number(ac.alt_baro ?? ac.alt_geom ?? 0);
        const heading = Number(ac.track ?? ac.true_heading ?? 0);
        const speedKnots = Number(ac.gs ?? 0);
        const dbFlags = Number(ac.dbFlags ?? 0);
        const isMil = corridor.military || (dbFlags & 1) === 1;
        aircraftMap.set(hex, {
          id: `gaia-ac-${hex}`,
          callsign,
          lat,
          lng,
          heading: Number.isFinite(heading) ? heading : 0,
          speedKnots: Number.isFinite(speedKnots) ? Math.round(speedKnots) : 0,
          altitudeFeet: Number.isFinite(altRaw) ? Math.max(0, Math.round(altRaw)) : 0,
          military: isMil,
          aircraftType: String(ac.t || 'Unknown'),
          registration: String(ac.r || '—'),
          squawk: String(ac.squawk || '—'),
          source: `ADSB.lol (${corridor.label})`,
        });
      }
    }

    const satellites: Array<{
      id: string;
      name: string;
      noradId: number;
      constellation: string;
      lat: number;
      lng: number;
      altitudeKm: number;
      velocityKms: number;
      inclinationDeg: number;
      orbitTrack: Array<{ lat: number; lng: number }>;
      source: string;
    }> = [];
    const seenNorad = new Set<number>();

    for (const batch of satBatches) {
      for (const { sg, rec } of batch) {
        const norad = Number(rec.NORAD_CAT_ID);
        if (!Number.isFinite(norad) || seenNorad.has(norad)) continue;
        const state = propagateOrbitalPosition(rec, now);
        if (!state) continue;
        seenNorad.add(norad);
        const orbitTrack =
          satellites.length < 48 || sg.group === 'stations' ? buildOrbitalGroundTrack(rec, now, 32) : [];
        satellites.push({
          id: `gaia-sat-${norad}`,
          name: String(rec.OBJECT_NAME || `NORAD ${norad}`).trim(),
          noradId: norad,
          constellation: sg.label,
          lat: state.lat,
          lng: state.lng,
          altitudeKm: state.altitudeKm,
          velocityKms: state.velocityKms,
          inclinationDeg: state.inclinationDeg,
          orbitTrack,
          source: `CelesTrak NORAD (${sg.group})`,
        });
      }
    }

    const aircraft = Array.from(aircraftMap.values());
    const payload = {
      fetchedAtUtc: now.toISOString(),
      aircraftCount: aircraft.length,
      satelliteCount: satellites.length,
      aircraft,
      satellites,
    };
    setCachedAiJson(cacheKey, payload, 60 * 1000);
    return { status: 200, data: payload };
  }

  // ── God's Eye View: Real Public Radio Browser Streams ───────────────────
  if (method === 'GET' && pathname === '/api/godseye/radio') {
    const country = String((query as Record<string, unknown> | undefined)?.country || '').trim().slice(0, 64);
    const cacheKey = `godseye_radio_${country.toLowerCase() || 'global'}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    const hosts = [
      'https://de1.api.radio-browser.info',
      'https://fr1.api.radio-browser.info',
      'https://all.api.radio-browser.info',
    ];
    let stations: Array<{
      id: string;
      name: string;
      country: string;
      countryCode: string;
      tags: string;
      url: string;
      bitrate: number;
      codec: string;
      lat: number | null;
      lng: number | null;
    }> = [];

    for (const host of hosts) {
      try {
        const endpoint = country
          ? `${host}/json/stations/bycountry/${encodeURIComponent(country)}?limit=24&order=votes&reverse=true&hidebroken=true`
          : `${host}/json/stations/topvote/36?hidebroken=true`;
        const resp = await withTimeout(
          fetch(endpoint, { headers: { 'User-Agent': 'MeridianDesk/1.0 GodsEyeView' } }),
          6000,
          'Radio Browser timeout'
        );
        if (!resp.ok) continue;
        const raw = (await resp.json()) as Array<Record<string, unknown>>;
        if (!Array.isArray(raw)) continue;
        stations = raw
          .map((s) => {
            const url = String(s.url_resolved || s.url || '').trim();
            if (!url.startsWith('https://')) return null;
            const lat = Number(s.geo_lat);
            const lng = Number(s.geo_long);
            return {
              id: String(s.stationuuid || url),
              name: String(s.name || 'Live Stream').trim().slice(0, 80),
              country: String(s.country || 'International').trim().slice(0, 60),
              countryCode: String(s.countrycode || '').trim().toUpperCase().slice(0, 4),
              tags: String(s.tags || '').trim().slice(0, 90),
              url,
              bitrate: Number.isFinite(Number(s.bitrate)) ? Number(s.bitrate) : 0,
              codec: String(s.codec || 'MP3').toUpperCase().slice(0, 12),
              lat: Number.isFinite(lat) ? lat : null,
              lng: Number.isFinite(lng) ? lng : null,
            };
          })
          .filter((s): s is NonNullable<typeof s> => s !== null)
          .slice(0, 24);
        if (stations.length > 0) break;
      } catch {
        // try next radio-browser mirror
      }
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      source: 'Radio Browser API (Public HTTPS Streams)',
      stations,
    };
    if (stations.length > 0) setCachedAiJson(cacheKey, payload, 10 * 60 * 1000);
    return { status: 200, data: payload };
  }

  // ── God's Eye View: Real NASA EONET Wildfires / Volcanoes / Storms ──────
  if (method === 'GET' && pathname === '/api/godseye/events') {
    const cacheKey = 'godseye_eonet_events';
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    let events: Array<{
      id: string;
      title: string;
      category: string;
      lat: number;
      lng: number;
      date: string;
      url: string;
    }> = [];

    try {
      const resp = await withTimeout(
        fetch(
          'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&category=wildfires,volcanoes,severeStorms,seaLakeIce&limit=50',
          { headers: { 'User-Agent': 'MeridianDesk/1.0 GodsEyeView' } }
        ),
        7000,
        'NASA EONET timeout'
      );
      if (resp.ok) {
        const data = (await resp.json()) as { events?: Array<Record<string, unknown>> };
        const rawEvents = Array.isArray(data?.events) ? data.events : [];
        events = rawEvents
          .map((ev) => {
            const geoms = Array.isArray(ev.geometry) ? (ev.geometry as Array<Record<string, unknown>>) : [];
            const lastGeom = geoms[geoms.length - 1];
            const coords = Array.isArray(lastGeom?.coordinates) ? lastGeom.coordinates : [];
            // Point [lon, lat] or Polygon [[lon, lat], ...]
            let lon = Number(coords[0]);
            let lat = Number(coords[1]);
            if (Array.isArray(coords[0]) && Array.isArray(coords[0][0])) {
              lon = Number(coords[0][0][0]);
              lat = Number(coords[0][0][1]);
            }
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
            const cats = Array.isArray(ev.categories) ? (ev.categories as Array<Record<string, unknown>>) : [];
            const sources = Array.isArray(ev.sources) ? (ev.sources as Array<Record<string, unknown>>) : [];
            return {
              id: String(ev.id || `${lat.toFixed(2)}-${lon.toFixed(2)}`),
              title: String(ev.title || 'Active Event').slice(0, 140),
              category: String(cats[0]?.title || cats[0]?.id || 'Hazard').slice(0, 40),
              lat,
              lng: lon,
              date: String(lastGeom?.date || ''),
              url: String(sources[0]?.url || ev.link || ''),
            };
          })
          .filter((e): e is NonNullable<typeof e> => e !== null);
      }
    } catch {
      // leave empty gracefully
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      source: 'NASA EONET v3 Open API',
      events,
    };
    if (events.length > 0) setCachedAiJson(cacheKey, payload, 5 * 60 * 1000);
    return { status: 200, data: payload };
  }

  // ── God's Eye View: AI "Ask the Planet" Copilot (Gemini Interactions) ───
  if (method === 'POST' && pathname === '/api/godseye/ask') {
    const prompt = String(body.prompt || '').trim().slice(0, 800);
    if (!prompt) {
      return { status: 400, data: { error: 'Prompt is required.' } };
    }
    const viewCtx = (body.context && typeof body.context === 'object' ? body.context : {}) as Record<string, unknown>;
    const summaryCounts = JSON.stringify(viewCtx.counts || {});
    const currentStyle = String(viewCtx.sensorStyle || 'optical');
    const currentPos = `lat=${viewCtx.lat ?? 0}, lon=${viewCtx.lon ?? 0}, altKm=${viewCtx.altKm ?? 13000}`;

    const result = await runStructuredAi(
      apiKey,
      [
        'You are the AI "Ask the Planet" tactical globe copilot inside God\'s Eye View.',
        'Respond concisely (1-2 sharp sentences) AND emit executable viewer actions matching the user request.',
        'Valid action types:',
        '- fly_to_location: { lat, lon, altKm, label }',
        '- set_visual_style: { style: "optical"|"thermal"|"surveillance"|"noir"|"retro"|"anime", ironbow?: boolean, blackHot?: boolean }',
        '- control_cockpit: { mode: "pilot"|"chase"|"overhead"|"free" }',
        '- track_nearest: { domain: "military"|"flight"|"satellite"|"vessel"|"train" }',
        '- set_cyber_sonar: { enabled: boolean }',
        '- set_detection: { enabled: boolean }',
        '- set_orbit: { enabled: boolean }',
        '- set_scope: { enabled: boolean }',
        '- set_layer_visibility: { layer: "flights"|"military"|"vessels"|"satellites"|"trains"|"earthquakes"|"events"|"cables"|"pois", visible: boolean }',
        '- annotate_map: { lat, lon, label, note }',
        '- clear_annotations: {}',
        '- control_radio: { action: "play"|"stop"|"next" }',
        '- zoom_to_globe: {}',
        'Never invent telemetry numbers beyond the provided context counts. If the user asks about a real place, provide accurate real-world lat/lon.',
      ].join('\n'),
      `Current camera: ${currentPos}, sensor=${currentStyle}, liveCounts=${summaryCounts}\nUser command: ${prompt}`,
      {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          actions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string' },
                lat: { type: 'number' },
                lon: { type: 'number' },
                altKm: { type: 'number' },
                label: { type: 'string' },
                note: { type: 'string' },
                style: { type: 'string' },
                ironbow: { type: 'boolean' },
                blackHot: { type: 'boolean' },
                mode: { type: 'string' },
                domain: { type: 'string' },
                enabled: { type: 'boolean' },
                layer: { type: 'string' },
                visible: { type: 'boolean' },
                action: { type: 'string' },
              },
              required: ['type'],
            },
          },
        },
        required: ['answer', 'actions'],
      },
      'minimal',
      0
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: result.data };
  }

  // ── God's Eye View: Launch Library 2 Upcoming Rocket Launches ───────────
  if (method === 'GET' && pathname === '/api/godseye/launches') {
    const cacheKey = 'godseye_launches_v1';
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    let launches: Array<{
      id: string;
      name: string;
      net: string;
      status: string;
      provider: string;
      rocket: string;
      pad: string;
      location: string;
      lat: number;
      lng: number;
      mission: string;
    }> = [];

    try {
      const resp = await withTimeout(
        fetch('https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=15&mode=detailed', {
          headers: {
            'User-Agent': 'MeridianDesk/1.0 GodsEyeView (+https://github.com/bilawalsidhu/gods-eye-view)',
          },
        }),
        8000,
        'Launch Library 2 timeout'
      );
      if (resp.ok) {
        const data = (await resp.json()) as { results?: Array<Record<string, unknown>> };
        const results = Array.isArray(data?.results) ? data.results : [];
        launches = results
          .map((item) => {
            const padObj = (item.pad && typeof item.pad === 'object' ? item.pad : {}) as Record<string, unknown>;
            const lat = Number(padObj.latitude);
            const lng = Number(padObj.longitude);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
            const locObj = (padObj.location && typeof padObj.location === 'object' ? padObj.location : {}) as Record<string, unknown>;
            const statusObj = (item.status && typeof item.status === 'object' ? item.status : {}) as Record<string, unknown>;
            const lspObj = (item.launch_service_provider && typeof item.launch_service_provider === 'object' ? item.launch_service_provider : {}) as Record<string, unknown>;
            const rocketObj = (item.rocket && typeof item.rocket === 'object' ? item.rocket : {}) as Record<string, unknown>;
            const cfgObj = (rocketObj.configuration && typeof rocketObj.configuration === 'object' ? rocketObj.configuration : {}) as Record<string, unknown>;
            const missionObj = (item.mission && typeof item.mission === 'object' ? item.mission : {}) as Record<string, unknown>;
            return {
              id: String(item.id || `${lat.toFixed(2)}-${lng.toFixed(2)}`),
              name: String(item.name || 'Orbital Launch').slice(0, 120),
              net: String(item.net || ''),
              status: String(statusObj.abbrev || statusObj.name || 'TBD').slice(0, 28),
              provider: String(lspObj.name || 'Space Agency').slice(0, 60),
              rocket: String(cfgObj.name || cfgObj.full_name || 'Launch Vehicle').slice(0, 60),
              pad: String(padObj.name || 'Launch Complex').slice(0, 80),
              location: String(locObj.name || '').slice(0, 80),
              lat,
              lng,
              mission: String(missionObj.description || '').slice(0, 220),
            };
          })
          .filter((l): l is NonNullable<typeof l> => l !== null);
      }
    } catch {
      // upstream rate-limited or unreachable
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      source: 'Launch Library 2 — The Space Devs',
      launches,
    };
    if (launches.length > 0) setCachedAiJson(cacheKey, payload, 15 * 60 * 1000);
    return { status: 200, data: payload };
  }

  // ── God's Eye View: Open-Meteo Live Weather & Air Quality at Camera ─────
  if (method === 'GET' && pathname === '/api/godseye/weather') {
    const qObj = (query as Record<string, unknown> | undefined) || {};
    const lat = Number(qObj.lat);
    const lon = Number(qObj.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { status: 400, data: { error: 'Valid lat and lon query params are required.' } };
    }
    const cacheKey = `godseye_wx_${lat.toFixed(1)}_${lon.toFixed(1)}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    let weather: Record<string, unknown> | null = null;
    let airQuality: Record<string, unknown> | null = null;

    const [wxRes, aqRes] = await Promise.allSettled([
      withTimeout(
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,weather_code`
        ),
        5000,
        'Open-Meteo weather timeout'
      ),
      withTimeout(
        fetch(
          `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone`
        ),
        5000,
        'Open-Meteo air quality timeout'
      ),
    ]);

    if (wxRes.status === 'fulfilled' && wxRes.value.ok) {
      const data = (await wxRes.value.json()) as { current?: Record<string, unknown> };
      if (data?.current) {
        weather = {
          temperatureC: Number(data.current.temperature_2m),
          humidityPct: Number(data.current.relative_humidity_2m),
          windKmh: Number(data.current.wind_speed_10m),
          windDirDeg: Number(data.current.wind_direction_10m),
          pressureHpa: Number(data.current.surface_pressure),
          cloudCoverPct: Number(data.current.cloud_cover),
          weatherCode: Number(data.current.weather_code),
        };
      }
    }
    if (aqRes.status === 'fulfilled' && aqRes.value.ok) {
      const data = (await aqRes.value.json()) as { current?: Record<string, unknown> };
      if (data?.current) {
        airQuality = {
          usAqi: Number(data.current.us_aqi),
          pm25: Number(data.current.pm2_5),
          pm10: Number(data.current.pm10),
          no2: Number(data.current.nitrogen_dioxide),
          ozone: Number(data.current.ozone),
        };
      }
    }

    const payload = {
      lat,
      lon,
      fetchedAt: new Date().toISOString(),
      source: 'Open-Meteo Weather & Air Quality (CC BY 4.0)',
      weather,
      airQuality,
    };
    if (weather || airQuality) setCachedAiJson(cacheKey, payload, 5 * 60 * 1000);
    return { status: 200, data: payload };
  }

  // ── God's Eye View: Keyless Place Search (Photon + Nominatim fallback) ──
  if (method === 'GET' && pathname === '/api/godseye/geocode') {
    const qObj = (query as Record<string, unknown> | undefined) || {};
    const q = String(qObj.q || '').trim().slice(0, 120);
    if (q.length < 2) {
      return { status: 200, data: { results: [] } };
    }
    const cacheKey = `godseye_geo_${q.toLowerCase()}`;
    const cached = getCachedAiJson(cacheKey);
    if (cached) return { status: 200, data: cached };

    let results: Array<{ name: string; subtitle: string; lat: number; lon: number; source: string }> = [];

    try {
      const pResp = await withTimeout(
        fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`, {
          headers: { 'User-Agent': 'MeridianDesk/1.0 GodsEyeView' },
        }),
        4500,
        'Photon geocode timeout'
      );
      if (pResp.ok) {
        const data = (await pResp.json()) as { features?: Array<Record<string, unknown>> };
        const feats = Array.isArray(data?.features) ? data.features : [];
        results = feats
          .map((f) => {
            const geom = (f.geometry && typeof f.geometry === 'object' ? f.geometry : {}) as Record<string, unknown>;
            const coords = Array.isArray(geom.coordinates) ? geom.coordinates : [];
            const lon = Number(coords[0]);
            const lat = Number(coords[1]);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
            const pr = (f.properties && typeof f.properties === 'object' ? f.properties : {}) as Record<string, unknown>;
            const name = String(pr.name || pr.city || pr.country || q).slice(0, 80);
            const subtitle = [pr.city, pr.state, pr.country].filter(Boolean).join(', ').slice(0, 90);
            return { name, subtitle, lat, lon, source: 'Photon' };
          })
          .filter((r): r is NonNullable<typeof r> => r !== null);
      }
    } catch {
      // fall through to Nominatim
    }

    if (results.length === 0) {
      try {
        const nResp = await withTimeout(
          fetch(
            `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(q)}`,
            { headers: { 'User-Agent': 'MeridianDesk/1.0 GodsEyeView' } }
          ),
          4500,
          'Nominatim timeout'
        );
        if (nResp.ok) {
          const arr = (await nResp.json()) as Array<Record<string, unknown>>;
          results = arr
            .map((item) => {
              const lat = Number(item.lat);
              const lon = Number(item.lon);
              if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
              const full = String(item.display_name || q);
              const parts = full.split(',').map((s) => s.trim());
              return {
                name: parts[0]?.slice(0, 80) || q,
                subtitle: parts.slice(1, 4).join(', ').slice(0, 90),
                lat,
                lon,
                source: 'Nominatim',
              };
            })
            .filter((r): r is NonNullable<typeof r> => r !== null);
        }
      } catch {
        // return empty gracefully
      }
    }

    const payload = { q, results };
    if (results.length > 0) setCachedAiJson(cacheKey, payload, 10 * 60 * 1000);
    return { status: 200, data: payload };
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
        timeout: 32000,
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
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high' = 'medium',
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

  const cacheKey = cacheTtlMs > 0 ? `${MERIDIAN_AI_MODEL}::${thinkingLevel}::${systemInstruction}::${prompt}` : '';
  if (cacheKey) {
    const cached = getCachedAiJson(cacheKey);
    if (cached) {
      return { ok: true, data: cached };
    }
  }

  const effectiveBaseLevel: 'minimal' | 'low' | 'medium' | 'high' =
    thinkingLevel === 'high' ? 'medium' : thinkingLevel === 'medium' ? 'low' : thinkingLevel;

  let lastStatus = 500;
  let lastError = 'AI request failed. Please retry.';

  for (const candidateModel of getOrderedAiModels()) {
    try {
      const attemptLevel = normalizeThinkingForModel(candidateModel, effectiveBaseLevel);
      const interaction = await withTimeout(
        ai.interactions.create({
          model: candidateModel,
          input: prompt,
          system_instruction: `${systemInstruction} Be concise and return JSON immediately.`,
          generation_config: {
            thinking_level: attemptLevel,
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
          store: false,
        }),
        candidateModel === 'gemini-3.5-flash-lite' ? 22000 : 28000,
        `AI request timed out on ${candidateModel}.`
      );

      const text = interaction.output_text ? interaction.output_text.trim() : '';
      if (!text) {
        lastStatus = 502;
        lastError = `Empty response received from ${candidateModel}.`;
        continue;
      }

      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        lastStatus = 502;
        lastError = `Expected JSON object response from ${candidateModel}.`;
        continue;
      }
      const resultObj = parsed as Record<string, unknown>;
      if (cacheKey && cacheTtlMs > 0) {
        setCachedAiJson(cacheKey, resultObj, cacheTtlMs);
      }
      return { ok: true, data: resultObj };
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      recordAiModelError(candidateModel, rawMsg);
      const parsed = extractGeminiError(err);
      lastStatus = parsed.status;
      lastError = parsed.message;
      // Stop retrying immediately on invalid/unauthorized key
      if (parsed.status === 403) {
        return { ok: false, status: parsed.status, error: parsed.message };
      }
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}
