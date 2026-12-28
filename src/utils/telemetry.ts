import { haversineDistanceKm, formatCoordPair, toGridLocator, compassDirection } from './geo';
import { formatIstDateTime } from './time';

export type LiveRouteDisplayMode = 'off' | 'selected' | 'all';
export type LiveDomainKey = 'FLT' | 'MIL' | 'SEA' | 'SUB' | 'SAT' | 'TRN' | 'REF';
export type TravelScope = 'domestic' | 'international';
export type ScopeFilter = 'ALL' | 'DOMESTIC' | 'INTERNATIONAL';
export type TelemetrySortMode = 'speed' | 'altitude' | 'distance' | 'callsign' | 'military';

export interface LiveAssetVisibility {
  FLT: boolean;
  MIL: boolean;
  SEA: boolean;
  SUB: boolean;
  SAT: boolean;
  TRN: boolean;
  REF: boolean;
}

export interface LiveTelemetryFilters {
  query: string;
  country: string;
  departure: string;
  landing: string;
}

export interface TelemetryAirportInfo {
  icao: string;
  iata?: string;
  name: string;
  countryCode?: string;
  regionName?: string;
  lat?: number;
  lng?: number;
}

export interface LiveAssetDetailsResponse {
  id: string;
  callsign: string;
  type: 'flight' | 'vessel' | 'satellite' | 'submarine' | 'train';
  registry: {
    registration?: string;
    manufacturer?: string;
    model?: string;
    icaoType?: string;
    registeredOwner?: string;
    operatorFlagCode?: string;
    modeS?: string;
    mmsi?: string;
    imo?: string;
    shipType?: string;
    flagCountry?: string;
    source: string;
  };
  route: {
    raw?: string;
    origin?: TelemetryAirportInfo;
    destination?: TelemetryAirportInfo;
    destinationLabel?: string;
    source: string;
  };
  crewPrivacyNotice: string;
  fetchedAt: string;
}

export interface AssetDossierAiResponse {
  crewStatus: string;
  typicalCrewRoles: string[];
  homeBaseHangar: string;
  maintenanceHub: string;
  operatorOverview: string;
  aircraftOrVesselSpecs: string;
  typicalRoutes: string;
  dataTransparency: string;
  generatedAt: string;
}

export interface TelemetrySearchAiResponse {
  country: string;
  departure: string;
  landing: string;
  keyword: string;
  domain: 'ALL' | LiveDomainKey;
  scanLat?: number;
  scanLng?: number;
  scanLabel?: string;
  rationale: string;
  generatedAt: string;
}

export interface GeoHubRef {
  label: string;
  country: string;
  code: string;
  lat: number;
  lng: number;
  radiusKm?: number;
  aliases: string[];
}

export const GLOBAL_TELEMETRY_HUBS: GeoHubRef[] = [
  { label: 'United States (East / JFK)', country: 'United States', code: 'KJFK', lat: 40.6413, lng: -73.7781, radiusKm: 500, aliases: ['usa', 'us', 'united states', 'america', 'jfk', 'new york', 'nyc', 'kjfk'] },
  { label: 'United States (West / LAX)', country: 'United States', code: 'KLAX', lat: 33.9416, lng: -118.4085, radiusKm: 500, aliases: ['lax', 'los angeles', 'california', 'klax'] },
  { label: 'United States (ORD / Chicago)', country: 'United States', code: 'KORD', lat: 41.9742, lng: -87.9073, radiusKm: 500, aliases: ['ord', 'chicago', 'kord'] },
  { label: 'United States (DFW / Dallas)', country: 'United States', code: 'KDFW', lat: 32.8998, lng: -97.0403, radiusKm: 500, aliases: ['dfw', 'dallas', 'kdfw'] },
  { label: 'United Kingdom (London / LHR)', country: 'United Kingdom', code: 'EGLL', lat: 51.47, lng: -0.4543, radiusKm: 420, aliases: ['uk', 'gb', 'britain', 'england', 'united kingdom', 'london', 'heathrow', 'lhr', 'egll'] },
  { label: 'France (Paris / CDG)', country: 'France', code: 'LFPG', lat: 49.0097, lng: 2.5479, radiusKm: 420, aliases: ['france', 'fr', 'paris', 'cdg', 'lfpg'] },
  { label: 'Germany (Frankfurt / FRA)', country: 'Germany', code: 'EDDF', lat: 50.0379, lng: 8.5622, radiusKm: 420, aliases: ['germany', 'de', 'frankfurt', 'fra', 'eddf', 'berlin', 'munich'] },
  { label: 'Netherlands (Amsterdam & Rotterdam)', country: 'Netherlands', code: 'EHAM', lat: 52.3105, lng: 4.7683, radiusKm: 320, aliases: ['netherlands', 'nl', 'holland', 'amsterdam', 'schiphol', 'ams', 'eham', 'rotterdam', 'nlrtm'] },
  { label: 'Spain (Madrid / MAD)', country: 'Spain', code: 'LEMD', lat: 40.4983, lng: -3.5676, radiusKm: 450, aliases: ['spain', 'es', 'madrid', 'mad', 'lemd', 'barcelona'] },
  { label: 'Italy (Rome / FCO)', country: 'Italy', code: 'LIRF', lat: 41.8003, lng: 12.2389, radiusKm: 450, aliases: ['italy', 'it', 'rome', 'fco', 'lirf', 'milan'] },
  { label: 'Turkey (Istanbul / IST)', country: 'Turkey', code: 'LTFM', lat: 41.2753, lng: 28.7519, radiusKm: 480, aliases: ['turkey', 'tr', 'istanbul', 'ist', 'ltfm', 'ankara', 'bosphorus'] },
  { label: 'Russia (Moscow / SVO)', country: 'Russia', code: 'UUEE', lat: 55.9726, lng: 37.4146, radiusKm: 600, aliases: ['russia', 'ru', 'moscow', 'svo', 'uuee'] },
  { label: 'UAE (Dubai / DXB)', country: 'United Arab Emirates', code: 'OMDB', lat: 25.2532, lng: 55.3657, radiusKm: 380, aliases: ['uae', 'ae', 'dubai', 'dxb', 'omdb', 'abu dhabi', 'auh', 'emirates', 'jebel ali'] },
  { label: 'Qatar (Doha / DOH)', country: 'Qatar', code: 'OTHH', lat: 25.2731, lng: 51.6081, radiusKm: 340, aliases: ['qatar', 'qa', 'doha', 'doh', 'othh', 'hamad'] },
  { label: 'Saudi Arabia (Riyadh / RUH)', country: 'Saudi Arabia', code: 'OERK', lat: 24.9576, lng: 46.6988, radiusKm: 600, aliases: ['saudi', 'saudi arabia', 'sa', 'riyadh', 'ruh', 'oerk', 'jeddah'] },
  { label: 'Israel (Tel Aviv / TLV)', country: 'Israel', code: 'LLBG', lat: 32.0055, lng: 34.8854, radiusKm: 320, aliases: ['israel', 'il', 'tel aviv', 'tlv', 'llbg'] },
  { label: 'Egypt (Cairo & Suez / CAI)', country: 'Egypt', code: 'HECA', lat: 30.1219, lng: 31.4056, radiusKm: 450, aliases: ['egypt', 'eg', 'cairo', 'cai', 'heca', 'suez', 'port said'] },
  { label: 'India (Delhi / DEL)', country: 'India', code: 'VIDP', lat: 28.5562, lng: 77.1, radiusKm: 550, aliases: ['india', 'in', 'delhi', 'new delhi', 'del', 'vidp'] },
  { label: 'India (Mumbai & JNPT / BOM)', country: 'India', code: 'VABB', lat: 19.0896, lng: 72.8656, radiusKm: 500, aliases: ['india', 'mumbai', 'bom', 'vabb', 'bombay', 'jnpt'] },
  { label: 'India (Bengaluru / BLR)', country: 'India', code: 'VOBL', lat: 13.1986, lng: 77.7066, radiusKm: 450, aliases: ['india', 'bengaluru', 'bangalore', 'blr', 'vobl'] },
  { label: 'India (Kolkata / CCU)', country: 'India', code: 'VECC', lat: 22.652, lng: 88.4463, radiusKm: 450, aliases: ['india', 'kolkata', 'ccu', 'vecc', 'calcutta'] },
  { label: 'India (Chennai / MAA)', country: 'India', code: 'VOMM', lat: 12.9941, lng: 80.1709, radiusKm: 450, aliases: ['india', 'chennai', 'maa', 'vomm', 'madras'] },
  { label: 'Pakistan (Karachi / KHI)', country: 'Pakistan', code: 'OPKC', lat: 24.9065, lng: 67.1608, radiusKm: 480, aliases: ['pakistan', 'pk', 'karachi', 'khi', 'opkc', 'islamabad'] },
  { label: 'Singapore (Changi & Malacca / SIN)', country: 'Singapore', code: 'WSSS', lat: 1.3644, lng: 103.9915, radiusKm: 420, aliases: ['singapore', 'sg', 'changi', 'sin', 'wsss', 'malacca'] },
  { label: 'Malaysia (Kuala Lumpur / KUL)', country: 'Malaysia', code: 'WMKK', lat: 2.7456, lng: 101.7099, radiusKm: 420, aliases: ['malaysia', 'my', 'kuala lumpur', 'kul', 'wmkk'] },
  { label: 'Thailand (Bangkok / BKK)', country: 'Thailand', code: 'VTBS', lat: 13.69, lng: 100.7501, radiusKm: 450, aliases: ['thailand', 'th', 'bangkok', 'bkk', 'vtbs'] },
  { label: 'China (Beijing / PEK)', country: 'China', code: 'ZBAA', lat: 40.0799, lng: 116.6031, radiusKm: 650, aliases: ['china', 'cn', 'beijing', 'pek', 'zbaa'] },
  { label: 'China (Shanghai / PVG)', country: 'China', code: 'ZSPD', lat: 31.1443, lng: 121.8083, radiusKm: 600, aliases: ['china', 'shanghai', 'pvg', 'zspd'] },
  { label: 'Hong Kong (HKG)', country: 'Hong Kong', code: 'VHHH', lat: 22.308, lng: 113.9185, radiusKm: 340, aliases: ['hong kong', 'hk', 'hkg', 'vhhh'] },
  { label: 'Japan (Tokyo / HND)', country: 'Japan', code: 'RJTT', lat: 35.5494, lng: 139.7798, radiusKm: 480, aliases: ['japan', 'jp', 'tokyo', 'haneda', 'narita', 'hnd', 'nrt', 'rjtt', 'rjaa'] },
  { label: 'South Korea (Seoul & Busan / ICN)', country: 'South Korea', code: 'RKSI', lat: 37.4602, lng: 126.4407, radiusKm: 420, aliases: ['south korea', 'korea', 'kr', 'seoul', 'incheon', 'icn', 'rksi', 'busan'] },
  { label: 'Taiwan (Taipei / TPE)', country: 'Taiwan', code: 'RCTP', lat: 25.0777, lng: 121.2328, radiusKm: 320, aliases: ['taiwan', 'tw', 'taipei', 'tpe', 'rctp'] },
  { label: 'Australia (Sydney / SYD)', country: 'Australia', code: 'YSSY', lat: -33.9399, lng: 151.1753, radiusKm: 650, aliases: ['australia', 'au', 'sydney', 'syd', 'yssy', 'melbourne'] },
  { label: 'Brazil (São Paulo / GRU)', country: 'Brazil', code: 'SBGR', lat: -23.4356, lng: -46.4731, radiusKm: 600, aliases: ['brazil', 'br', 'sao paulo', 'gru', 'sbgr', 'rio'] },
  { label: 'South Africa (Johannesburg / JNB)', country: 'South Africa', code: 'FAOR', lat: -26.1367, lng: 28.2411, radiusKm: 600, aliases: ['south africa', 'za', 'johannesburg', 'jnb', 'faor', 'cape town'] },
  { label: 'Canada (Toronto / YYZ)', country: 'Canada', code: 'CYYZ', lat: 43.6777, lng: -79.6248, radiusKm: 550, aliases: ['canada', 'ca', 'toronto', 'yyz', 'cyyz', 'vancouver'] },
  { label: 'Finland (Helsinki & Baltic / HEL)', country: 'Finland', code: 'EFHK', lat: 60.3172, lng: 24.9633, radiusKm: 450, aliases: ['finland', 'fi', 'helsinki', 'hel', 'efhk', 'fihel', 'baltic', 'turku', 'kotka'] },
  { label: 'Sweden (Stockholm / ARN)', country: 'Sweden', code: 'ESSA', lat: 59.6519, lng: 17.9186, radiusKm: 450, aliases: ['sweden', 'se', 'stockholm', 'arn', 'essa', 'sesto', 'baltic'] },
  { label: 'Poland (Gdansk / GDN)', country: 'Poland', code: 'EPGD', lat: 54.3776, lng: 18.4662, radiusKm: 420, aliases: ['poland', 'pl', 'gdansk', 'plgdn', 'warsaw', 'baltic'] },
  { label: 'Norway (Oslo / OSL)', country: 'Norway', code: 'ENGM', lat: 60.1976, lng: 11.1004, radiusKm: 450, aliases: ['norway', 'no', 'oslo', 'osl', 'engm'] },
  { label: 'Switzerland (Zurich / ZRH)', country: 'Switzerland', code: 'LSZH', lat: 47.4647, lng: 8.5492, radiusKm: 320, aliases: ['switzerland', 'ch', 'zurich', 'zrh', 'lszh', 'geneva'] },
  { label: 'Ukraine (Kyiv Region)', country: 'Ukraine', code: 'UKBB', lat: 50.345, lng: 30.8947, radiusKm: 520, aliases: ['ukraine', 'ua', 'kyiv', 'kiev', 'ukbb'] },
  { label: 'Indonesia (Jakarta / CGK)', country: 'Indonesia', code: 'WIII', lat: -6.1256, lng: 106.6559, radiusKm: 550, aliases: ['indonesia', 'id', 'jakarta', 'cgk', 'wiii'] },
  { label: 'Iran (Tehran & Hormuz / IKA)', country: 'Iran', code: 'OIIE', lat: 35.4161, lng: 51.1522, radiusKm: 600, aliases: ['iran', 'ir', 'tehran', 'ika', 'oiie', 'hormuz'] },
];

export interface TelemetryTheaterPreset {
  id: string;
  label: string;
  domain: 'ALL' | LiveDomainKey;
  filters: LiveTelemetryFilters;
  scanCenter?: { lat: number; lng: number; dist: number; label: string };
}

export const TELEMETRY_THEATER_PRESETS: TelemetryTheaterPreset[] = [
  {
    id: 'global',
    label: 'Global All',
    domain: 'ALL',
    filters: { query: '', country: '', departure: '', landing: '' },
  },
  {
    id: 'india',
    label: 'India Airspace',
    domain: 'ALL',
    filters: { query: '', country: 'India', departure: '', landing: '' },
    scanCenter: { lat: 23.5, lng: 78.5, dist: 350, label: 'India Subcontinent' },
  },
  {
    id: 'mideast',
    label: 'Middle East / Gulf',
    domain: 'ALL',
    filters: { query: '', country: 'UAE', departure: '', landing: '' },
    scanCenter: { lat: 25.3, lng: 53.5, dist: 350, label: 'Persian Gulf & Levant' },
  },
  {
    id: 'europe',
    label: 'Europe & UK',
    domain: 'ALL',
    filters: { query: '', country: 'United Kingdom', departure: '', landing: '' },
    scanCenter: { lat: 51.2, lng: 2.5, dist: 350, label: 'Western Europe & UK' },
  },
  {
    id: 'baltic_sea',
    label: 'Baltic AIS Ships',
    domain: 'SEA',
    filters: { query: '', country: '', departure: '', landing: '' },
    scanCenter: { lat: 59.8, lng: 22.8, dist: 300, label: 'Baltic Sea AIS Corridor' },
  },
  {
    id: 'mil_watch',
    label: 'Military / State',
    domain: 'MIL',
    filters: { query: '', country: '', departure: '', landing: '' },
  },
  {
    id: 'orbital',
    label: 'Orbital Satellites',
    domain: 'SAT',
    filters: { query: '', country: '', departure: '', landing: '' },
  },
  {
    id: 'rail_global',
    label: 'Global Trains & Rail',
    domain: 'TRN',
    filters: { query: '', country: '', departure: '', landing: '' },
  },
];

export const DEFAULT_ASSET_VISIBILITY: LiveAssetVisibility = {
  FLT: true,
  MIL: true,
  SEA: true,
  SUB: true,
  SAT: true,
  TRN: true,
  REF: false,
};

export interface FilterableAsset {
  id: string;
  callsign: string;
  type: 'Satellite' | 'Vessel' | 'Airborne' | 'Submarine' | 'Train' | 'Ground Unit';
  lat?: number;
  lng?: number;
  speedKnots?: number;
  altitudeMeters?: number;
  military?: boolean;
  verifiedLive?: boolean;
  scope?: TravelScope;
  originCountry?: string;
  organization?: string;
  registration?: string;
  aircraftOrVesselType?: string;
  destination?: string;
  origin?: string;
  routeLabel?: string;
  mission: string;
  mmsi?: string;
  imo?: string;
  squawk?: string;
}

export function getAssetDomainKey(asset: FilterableAsset): LiveDomainKey {
  if (asset.type === 'Train') return 'TRN';
  if (asset.type === 'Submarine') return 'SUB';
  if (asset.verifiedLive === false) return 'REF';
  if (asset.type === 'Satellite') return 'SAT';
  if (asset.type === 'Airborne' && asset.military) return 'MIL';
  if (asset.type === 'Airborne') return 'FLT';
  return 'SEA';
}

const ICAO_COUNTRY_PREFIXES: Array<[string, string]> = [
  ['VIDP', 'India'], ['VABB', 'India'], ['VOBL', 'India'], ['VECC', 'India'], ['VOMM', 'India'],
  ['VI', 'India'], ['VA', 'India'], ['VE', 'India'], ['VO', 'India'],
  ['EG', 'United Kingdom'],
  ['LF', 'France'],
  ['ED', 'Germany'], ['ET', 'Germany'],
  ['EH', 'Netherlands'],
  ['LE', 'Spain'], ['GC', 'Spain'],
  ['LI', 'Italy'],
  ['LS', 'Switzerland'],
  ['EF', 'Finland'],
  ['ES', 'Sweden'],
  ['EN', 'Norway'],
  ['EP', 'Poland'],
  ['LT', 'Turkey'],
  ['UK', 'Ukraine'],
  ['UU', 'Russia'], ['UL', 'Russia'], ['UN', 'Russia'], ['US', 'Russia'], ['UH', 'Russia'],
  ['OM', 'United Arab Emirates'],
  ['OT', 'Qatar'],
  ['OE', 'Saudi Arabia'],
  ['LL', 'Israel'],
  ['HE', 'Egypt'],
  ['OP', 'Pakistan'],
  ['WS', 'Singapore'],
  ['WM', 'Malaysia'], ['WB', 'Malaysia'],
  ['VT', 'Thailand'],
  ['WI', 'Indonesia'], ['WA', 'Indonesia'],
  ['ZB', 'China'], ['ZS', 'China'], ['ZG', 'China'], ['ZL', 'China'], ['ZU', 'China'], ['ZH', 'China'], ['ZY', 'China'],
  ['VH', 'Hong Kong'],
  ['RJ', 'Japan'], ['RO', 'Japan'],
  ['RK', 'South Korea'],
  ['RC', 'Taiwan'],
  ['YS', 'Australia'], ['YM', 'Australia'], ['YB', 'Australia'], ['YP', 'Australia'],
  ['SB', 'Brazil'],
  ['FA', 'South Africa'],
  ['CY', 'Canada'],
  ['K', 'United States'], ['PA', 'United States'], ['PH', 'United States'],
];

function extractIcaoToken(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.trim().toUpperCase();
  const parts = cleaned.split('/').map((s) => s.trim());
  const four = parts.find((p) => /^[A-Z]{4}$/.test(p));
  if (four) return four;
  const match = cleaned.match(/\b([A-Z]{4})\b/);
  return match ? match[1] : '';
}

export function inferCountryFromIcao(rawCode?: string): string | null {
  const icao = extractIcaoToken(rawCode);
  if (!icao) return null;
  for (const [prefix, country] of ICAO_COUNTRY_PREFIXES) {
    if (icao.startsWith(prefix)) return country;
  }
  return null;
}

/**
 * Classifies a flight as 'domestic' (local within one country) or 'international'
 * (cross-border). Prefers explicit origin/destination ICAO codes when available,
 * then falls back to carrier country vs current airspace/region.
 */
export function classifyFlightScope(input: {
  origin?: string;
  destination?: string;
  originCountry?: string;
  organization?: string;
  callsign?: string;
  military?: boolean;
  lat?: number;
  lng?: number;
}): TravelScope {
  const origCountry = inferCountryFromIcao(input.origin);
  const destCountry = inferCountryFromIcao(input.destination);
  if (origCountry && destCountry) {
    return origCountry === destCountry ? 'domestic' : 'international';
  }

  const label = (input.originCountry || '').trim();
  const parts = label.split('·').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const carrierCountry = parts.length >= 2 ? parts[0] : '';
  const regionLabel = parts.length >= 2 ? parts[1] : label.toLowerCase();

  // Military state flights crossing regions are typically strategic international missions
  if (input.military) {
    if (regionLabel.includes('global')) return 'international';
    if (origCountry && !regionLabel.includes(origCountry.toLowerCase())) return 'international';
    return 'international';
  }

  // Known region-to-carrier domestic matches
  const regionDomesticCountries: Record<string, string[]> = {
    'south asia': ['india', 'pakistan', 'sri lanka', 'bangladesh', 'nepal'],
    'us east': ['united states'],
    'us west': ['united states'],
    'east asia': ['japan'],
    'oceania': ['australia'],
    'south america': ['brazil'],
    'africa': ['south africa'],
    'middle east': ['united arab emirates', 'uae', 'qatar'],
    'se asia': ['singapore', 'malaysia'],
  };

  if (carrierCountry && regionDomesticCountries[regionLabel]) {
    if (regionDomesticCountries[regionLabel].includes(carrierCountry)) {
      return 'domestic';
    }
    return 'international';
  }

  // Europe is dense with cross-border flights; mark known major long-haul carriers or cross-region as international
  const intlOnlyHints = ['emirates', 'qatar', 'etihad', 'singapore', 'cathay', 'turkish', 'british airways', 'air france', 'lufthansa', 'klm', 'korean', 'delta', 'united', 'american'];
  const orgLower = (input.organization || '').toLowerCase();
  if (regionLabel === 'europe' && intlOnlyHints.some((h) => orgLower.includes(h))) {
    return 'international';
  }

  // Major domestic-dominant carriers in US/India/Japan/China/Australia
  const domesticStrong = ['indigo', 'spicejet', 'akasa', 'air india express', 'southwest', 'jetblue', 'ryanair', 'easyjet', 'jetstar'];
  const domesticPrefixes = ['IGO', 'SEJ', 'AKJ', 'AXB', 'SWA', 'JBU', 'JST', 'VTI', 'SKW', 'RPA', 'FFT', 'NKS', 'ASA'];
  const csPrefix = (input.callsign || '').trim().toUpperCase().slice(0, 3);
  if (domesticStrong.some((h) => orgLower.includes(h)) || domesticPrefixes.includes(csPrefix)) {
    return 'domestic';
  }

  if (origCountry && carrierCountry && origCountry.toLowerCase() !== carrierCountry) {
    return 'international';
  }

  // Nearest hub heuristic
  if (typeof input.lat === 'number' && typeof input.lng === 'number' && carrierCountry) {
    const matchingHubs = findMatchingHubs(carrierCountry);
    if (matchingHubs.length > 0) {
      const insideHome = matchingHubs.some(
        (h) => haversineDistanceKm({ lat: input.lat!, lng: input.lng! }, { lat: h.lat, lng: h.lng }) <= (h.radiusKm ?? 550) * 1.4
      );
      return insideHome ? 'domestic' : 'international';
    }
  }

  return 'international';
}

export function findMatchingHubs(query: string): GeoHubRef[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact = GLOBAL_TELEMETRY_HUBS.filter(
    (h) =>
      h.code.toLowerCase() === q ||
      h.country.toLowerCase() === q ||
      h.aliases.some((a) => a === q)
  );
  if (exact.length > 0) return exact;
  return GLOBAL_TELEMETRY_HUBS.filter(
    (h) =>
      h.country.toLowerCase().includes(q) ||
      h.label.toLowerCase().includes(q) ||
      h.aliases.some((a) => a === q || (q.length >= 3 && (a.includes(q) || q.includes(a))))
  );
}

export function resolveGeoHub(query: string): GeoHubRef | null {
  return findMatchingHubs(query)[0] ?? null;
}

export function inferCountryKeywords(countryInput: string): string[] {
  const q = countryInput.trim().toLowerCase();
  if (!q) return [];
  const terms = new Set<string>([q]);
  for (const hub of findMatchingHubs(q)) {
    terms.add(hub.country.toLowerCase());
    terms.add(hub.code.toLowerCase());
    hub.aliases.forEach((a) => {
      if (a.length >= 2) terms.add(a);
    });
  }
  return Array.from(terms);
}

function isNearAnyHub(asset: FilterableAsset, hubs: GeoHubRef[], scaleRadius = 1): boolean {
  if (
    hubs.length === 0 ||
    typeof asset.lat !== 'number' ||
    typeof asset.lng !== 'number' ||
    !Number.isFinite(asset.lat) ||
    !Number.isFinite(asset.lng)
  ) {
    return false;
  }
  return hubs.some((h) => {
    const limitKm = (h.radiusKm ?? 420) * scaleRadius;
    return haversineDistanceKm({ lat: asset.lat!, lng: asset.lng! }, { lat: h.lat, lng: h.lng }) <= limitKm;
  });
}

export function matchesAssetFilters(
  asset: FilterableAsset,
  visibility: LiveAssetVisibility,
  filters: LiveTelemetryFilters,
  domainFocus: 'ALL' | LiveDomainKey = 'ALL',
  scopeFilter: ScopeFilter = 'ALL'
): boolean {
  const dk = getAssetDomainKey(asset);
  if (!visibility[dk]) return false;
  if (domainFocus !== 'ALL' && dk !== domainFocus) return false;
  if (scopeFilter !== 'ALL' && (asset.type === 'Airborne' || asset.type === 'Train')) {
    const resolvedScope: TravelScope =
      asset.scope ??
      (asset.type === 'Airborne'
        ? classifyFlightScope({
            origin: asset.origin,
            destination: asset.destination,
            originCountry: asset.originCountry,
            organization: asset.organization,
            callsign: asset.callsign,
            military: asset.military,
            lat: asset.lat,
            lng: asset.lng,
          })
        : 'domestic');
    if (scopeFilter === 'DOMESTIC' && resolvedScope !== 'domestic') return false;
    if (scopeFilter === 'INTERNATIONAL' && resolvedScope !== 'international') return false;
  }

  const haystack = [
    asset.callsign,
    asset.originCountry,
    asset.organization,
    asset.registration,
    asset.aircraftOrVesselType,
    asset.origin,
    asset.destination,
    asset.routeLabel,
    asset.mission,
    asset.mmsi,
    asset.imo,
    asset.squawk,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const q = filters.query.trim().toLowerCase();
  if (q && !haystack.includes(q)) return false;

  const rawCountry = filters.country.trim();
  if (rawCountry) {
    const countryTerms = inferCountryKeywords(rawCountry);
    const matchingHubs = findMatchingHubs(rawCountry);
    const textMatch = countryTerms.some((t) => haystack.includes(t));
    // Regional geo-proximity fallback ensures planes flying through Indian/UK/US/Gulf airspace match even if registered abroad
    const geoMatch = asset.type !== 'Satellite' && isNearAnyHub(asset, matchingHubs, 1.5);
    if (!textMatch && !geoMatch) return false;
  }

  const dep = filters.departure.trim().toLowerCase();
  if (dep) {
    const depTerms = inferCountryKeywords(dep);
    const depHubs = findMatchingHubs(dep);
    const explicitOrigin = (asset.origin || '').trim().toLowerCase();
    const depText = [asset.origin, asset.originCountry, asset.routeLabel, asset.organization]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const textMatch = depTerms.some((t) => depText.includes(t));
    // If an asset has no filed origin airport yet, allow geo-proximity within departure hub airspace
    const geoMatch = !explicitOrigin && asset.type !== 'Satellite' && isNearAnyHub(asset, depHubs, 0.9);
    if (!textMatch && !geoMatch) return false;
  }

  const arr = filters.landing.trim().toLowerCase();
  if (arr) {
    const arrTerms = inferCountryKeywords(arr);
    const arrHubs = findMatchingHubs(arr);
    const explicitDest = (asset.destination || '').trim().toLowerCase();
    const arrText = [asset.destination, asset.routeLabel, asset.mission]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const textMatch = arrTerms.some((t) => arrText.includes(t));
    // If destination isn't broadcast yet (typical for raw ADS-B before HexDB route lookup), match aircraft inside approach radius
    const geoMatch = !explicitDest && asset.type !== 'Satellite' && isNearAnyHub(asset, arrHubs, 0.9);
    if (!textMatch && !geoMatch) return false;
  }

  return true;
}

export function sortTelemetryAssets<T extends FilterableAsset>(
  assets: T[],
  sortMode: TelemetrySortMode,
  cameraCenter?: { lat: number; lng: number }
): T[] {
  const copy = [...assets];
  copy.sort((a, b) => {
    if (sortMode === 'military') {
      const am = a.military ? 1 : 0;
      const bm = b.military ? 1 : 0;
      if (bm !== am) return bm - am;
      return (b.speedKnots ?? 0) - (a.speedKnots ?? 0);
    }
    if (sortMode === 'altitude') {
      return (b.altitudeMeters ?? 0) - (a.altitudeMeters ?? 0);
    }
    if (sortMode === 'callsign') {
      return a.callsign.localeCompare(b.callsign);
    }
    if (sortMode === 'distance' && cameraCenter) {
      const da =
        typeof a.lat === 'number' && typeof a.lng === 'number'
          ? haversineDistanceKm(cameraCenter, { lat: a.lat, lng: a.lng })
          : Number.POSITIVE_INFINITY;
      const db =
        typeof b.lat === 'number' && typeof b.lng === 'number'
          ? haversineDistanceKm(cameraCenter, { lat: b.lat, lng: b.lng })
          : Number.POSITIVE_INFINITY;
      return da - db;
    }
    return (b.speedKnots ?? 0) - (a.speedKnots ?? 0);
  });
  return copy;
}

export function buildTelemetryBriefText(
  asset: FilterableAsset & { lat: number; lng: number; heading: number; speedKnots: number; altitudeMeters?: number; lastPingIso?: string; source?: string },
  details?: LiveAssetDetailsResponse,
  dossier?: AssetDossierAiResponse
): string {
  const owner = details?.registry.registeredOwner || asset.organization || asset.originCountry || 'Unknown Operator';
  const reg = details?.registry.registration || asset.registration || 'N/A';
  const model =
    [details?.registry.manufacturer, details?.registry.model].filter(Boolean).join(' ') ||
    asset.aircraftOrVesselType ||
    asset.type;
  const orig = details?.route.origin
    ? `${details.route.origin.iata || details.route.origin.icao} (${details.route.origin.name})`
    : asset.origin || asset.originCountry || 'Open Sector';
  const dest = details?.route.destination
    ? `${details.route.destination.iata || details.route.destination.icao} (${details.route.destination.name})`
    : asset.destination || 'Unfiled';
  const speedText =
    asset.type === 'Train'
      ? `${Math.round(asset.speedKnots * 1.852)} km/h`
      : `${asset.speedKnots} kt`;
  const scopeText =
    asset.scope === 'international'
      ? ' | Scope: International'
      : asset.scope === 'domestic'
        ? ' | Scope: Local / Domestic'
        : '';
  return [
    `[MERIDIAN TELEMETRY BRIEF · ${asset.callsign}]`,
    `Domain: ${asset.military ? 'MILITARY / STATE' : asset.type}${scopeText} | Owner: ${owner}`,
    `Tail/ID: ${reg} | Class: ${model}${asset.squawk ? ` | Squawk: ${asset.squawk}` : ''}${asset.mmsi ? ` | MMSI: ${asset.mmsi}` : ''}`,
    `Position: ${formatCoordPair(asset.lat, asset.lng)} (${toGridLocator(asset.lat, asset.lng)})`,
    `Kinematics: ${speedText} | HDG ${asset.heading}° (${compassDirection(asset.heading)}) | ALT ${Math.round(asset.altitudeMeters ?? 0)} m`,
    `Route: ${orig} -> ${dest}`,
    `Last Ping (IST): ${asset.lastPingIso ? formatIstDateTime(asset.lastPingIso) : 'Live'}`,
    dossier ? `Home Base/Hangar: ${dossier.homeBaseHangar}` : '',
    `Source: ${details?.registry.source || asset.source || 'Desk Telemetry'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function parseRoutePair(rawRoute?: string): { originCode?: string; destinationCode?: string } {
  if (!rawRoute) return {};
  const cleaned = rawRoute.trim().toUpperCase();
  const m = cleaned.match(/^([A-Z0-9]{3,4})\s*[-→/>]\s*([A-Z0-9]{3,4})$/);
  if (!m) return {};
  return { originCode: m[1], destinationCode: m[2] };
}

export function countEnabledDomains(visibility: LiveAssetVisibility): number {
  return Object.values(visibility).filter(Boolean).length;
}

