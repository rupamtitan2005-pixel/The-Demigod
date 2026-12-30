import type {
  AdsbFlightPhase,
  AirportBoardResponse,
  AirportMetarSummary,
  LiveAirportFlight,
  OsmNearbyAirport,
  WorldAirlineHub,
} from '../src/data/globalAllAirlineTypes';

const routeLookupCache = new Map<
  string,
  { expiresAt: number; airline?: string; origin?: string; destination?: string }
>();

function haversineNm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3440.065; // Earth radius in nautical miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return haversineNm(lat1, lng1, lat2, lng2) * 1.852;
}

export function classifyAdsbFlightPhase(
  altBaro: number | string | null | undefined,
  baroRate: number | null | undefined
): AdsbFlightPhase {
  if (altBaro === 'ground' || altBaro === 0) return 'on_ground';
  const alt = typeof altBaro === 'number' ? altBaro : null;
  const vs = typeof baroRate === 'number' ? baroRate : 0;
  if (alt !== null && alt < 18000) {
    if (vs >= 250) return 'departure';
    if (vs <= -250) return 'arrival';
  }
  return 'overflight';
}

export function classifyOsmAerowayType(tags: Record<string, string | undefined>): string {
  const aw = (tags.aeroway || '').toLowerCase();
  const type = (tags['aerodrome:type'] || tags.aerodrome || '').toLowerCase();
  const name = (tags.name || '').toLowerCase();
  if (aw === 'heliport' || aw === 'helipad') return 'Heliport / Helipad';
  if (type === 'military' || tags.military === 'airfield' || name.includes('air base') || name.includes('air force')) {
    return 'Military Airbase';
  }
  if (tags.seaplane === 'yes' || name.includes('seaplane') || name.includes('water aerodrome')) {
    return 'Seaplane Base';
  }
  if (type === 'international' || name.includes('international')) return 'International Airport';
  if (type === 'cargo' || name.includes('cargo')) return 'Cargo Airport';
  if (type === 'gliding' || aw === 'airstrip') return 'Airstrip / Glider';
  if (type === 'regional' || type === 'public') return 'Regional Aerodrome';
  return 'Aerodrome / Airfield';
}

async function lookupRouteAdsbdb(
  callsign: string
): Promise<{ airline?: string; origin?: string; destination?: string }> {
  const clean = callsign.trim().toUpperCase();
  if (!clean || clean.length < 3) return {};
  const cached = routeLookupCache.get(clean);
  if (cached && Date.now() < cached.expiresAt) {
    return { airline: cached.airline, origin: cached.origin, destination: cached.destination };
  }
  try {
    const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(clean)}`, {
      headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
      signal: AbortSignal.timeout(2800),
    });
    if (!res.ok) {
      routeLookupCache.set(clean, { expiresAt: Date.now() + 5 * 60 * 1000 });
      return {};
    }
    const json = (await res.json()) as {
      response?: {
        flightroute?: {
          airline?: { name?: string };
          origin?: { iata_code?: string; icao_code?: string; municipality?: string };
          destination?: { iata_code?: string; icao_code?: string; municipality?: string };
        };
      };
    };
    const fr = json.response?.flightroute;
    const result = {
      airline: fr?.airline?.name || undefined,
      origin: fr?.origin?.iata_code || fr?.origin?.icao_code || undefined,
      destination: fr?.destination?.iata_code || fr?.destination?.icao_code || undefined,
    };
    routeLookupCache.set(clean, { expiresAt: Date.now() + 10 * 60 * 1000, ...result });
    return result;
  } catch {
    return {};
  }
}

async function fetchAirportMetar(icao: string): Promise<AirportMetarSummary | null> {
  if (!icao || icao.length !== 4) return null;
  try {
    const res = await fetch(
      `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao)}&format=json`,
      {
        headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!res.ok) return null;
    const arr = (await res.json()) as Array<{
      icaoId?: string;
      rawOb?: string;
      temp?: number;
      dewp?: number;
      wdir?: number;
      wspd?: number;
      visib?: string | number;
      altim?: number;
      reportTime?: string;
    }>;
    const m = Array.isArray(arr) ? arr[0] : undefined;
    if (!m?.rawOb) return null;
    return {
      icaoId: m.icaoId || icao,
      rawOb: m.rawOb,
      tempC: typeof m.temp === 'number' ? m.temp : null,
      dewpC: typeof m.dewp === 'number' ? m.dewp : null,
      windDirDeg: typeof m.wdir === 'number' ? m.wdir : null,
      windSpeedKt: typeof m.wspd === 'number' ? m.wspd : null,
      visibility: m.visib !== undefined && m.visib !== null ? String(m.visib) : null,
      altimHpa: typeof m.altim === 'number' ? m.altim : null,
      reportTime: m.reportTime || null,
    };
  } catch {
    return null;
  }
}

export async function fetchAirportLiveBoard(hub: WorldAirlineHub): Promise<AirportBoardResponse> {
  const fetchedAt = new Date().toISOString();
  const radiusNm = 22;

  const [adsbResult, metar] = await Promise.all([
    fetch(`https://api.adsb.lol/v2/lat/${hub.lat}/lon/${hub.lng}/dist/${radiusNm}`, {
      headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
      signal: AbortSignal.timeout(7000),
    })
      .then(async (r) => {
        if (!r.ok) return null;
        return (await r.json()) as {
          ac?: Array<{
            hex?: string;
            flight?: string;
            r?: string;
            t?: string;
            alt_baro?: number | string;
            gs?: number;
            baro_rate?: number;
            track?: number;
            squawk?: string;
            emergency?: string;
            lat?: number;
            lon?: number;
          }>;
        };
      })
      .catch(() => null),
    fetchAirportMetar(hub.icao),
  ]);

  const rawAircraft = Array.isArray(adsbResult?.ac) ? adsbResult.ac : [];
  const mapped: LiveAirportFlight[] = rawAircraft
    .map((ac) => {
      const dist =
        typeof ac.lat === 'number' && typeof ac.lon === 'number'
          ? haversineNm(hub.lat, hub.lng, ac.lat, ac.lon)
          : radiusNm;
      const callsign = (ac.flight || ac.r || ac.hex || 'UNKNOWN').trim();
      const altFt = typeof ac.alt_baro === 'number' ? Math.round(ac.alt_baro) : ac.alt_baro === 'ground' ? 0 : null;
      return {
        id: ac.hex || `${callsign}-${Math.round(dist * 10)}`,
        callsign,
        hex: ac.hex || '',
        registration: ac.r || undefined,
        aircraftType: ac.t || undefined,
        phase: classifyAdsbFlightPhase(ac.alt_baro, ac.baro_rate),
        altitudeFt: altFt,
        groundSpeedKt: typeof ac.gs === 'number' ? Math.round(ac.gs) : null,
        verticalRateFpm: typeof ac.baro_rate === 'number' ? Math.round(ac.baro_rate) : null,
        trackDeg: typeof ac.track === 'number' ? Math.round(ac.track) : null,
        distanceNm: Number(dist.toFixed(1)),
        squawk: ac.squawk || undefined,
        emergency: ac.emergency && ac.emergency !== 'none' ? ac.emergency : undefined,
        lat: typeof ac.lat === 'number' ? ac.lat : undefined,
        lng: typeof ac.lon === 'number' ? ac.lon : undefined,
      };
    })
    .sort((a, b) => {
      // Prioritize arrivals, departures, and ground movements near the field
      const score = (f: LiveAirportFlight) =>
        f.phase === 'on_ground' ? 0 : f.phase === 'arrival' ? 1 : f.phase === 'departure' ? 2 : 3;
      const diff = score(a) - score(b);
      return diff !== 0 ? diff : a.distanceNm - b.distanceNm;
    })
    .slice(0, 24);

  // Enrich up to 8 closest real callsigns with airline/origin/destination via keyless ADSBDB
  const enrichTargets = mapped.filter((f) => /^[A-Z]{2,3}\d/.test(f.callsign)).slice(0, 8);
  await Promise.all(
    enrichTargets.map(async (f) => {
      const info = await lookupRouteAdsbdb(f.callsign);
      if (info.airline) f.airline = info.airline;
      if (info.origin) f.origin = info.origin;
      if (info.destination) f.destination = info.destination;
    })
  );

  const hasLive = mapped.length > 0 || Boolean(metar);
  return {
    hubId: hub.id,
    icao: hub.icao,
    iata: hub.iata,
    provider: 'ADSB.lol Live Radar + ADSBDB Route Lookup + NOAA METAR',
    sourceUrl: 'https://api.adsb.lol/',
    live: hasLive,
    fetchedAt,
    limitations: hasLive
      ? 'Live ADS-B shows real-time aircraft climbing, descending, taxiing, and overflying within 22 NM — not airline gate assignments or delay estimates. Reference schedules appear below.'
      : 'No live ADS-B aircraft currently reported within 22 NM (or feed temporarily unreachable). Displaying published reference airline schedules only (no simulated live flights).',
    metar,
    flights: mapped,
  };
}

export async function fetchNearbyOsmAirports(
  lat: number,
  lng: number,
  radiusKm = 35
): Promise<{ stations: OsmNearbyAirport[]; sourceUrl: string; fetchedAt: string }> {
  const clampedKm = Math.max(5, Math.min(80, Number.isFinite(radiusKm) ? radiusKm : 35));
  const rMeters = Math.round(clampedKm * 1000);
  const ql = `[out:json][timeout:8];(node["aeroway"~"aerodrome|heliport|helipad|airstrip"](around:${rMeters},${lat},${lng});way["aeroway"~"aerodrome|heliport|airstrip"](around:${rMeters},${lat},${lng}););out center 50;`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'MeridianDesk-GeoResearch/2.0',
      Accept: 'application/json',
    },
    body: `data=${encodeURIComponent(ql)}`,
    signal: AbortSignal.timeout(9500),
  });
  if (!res.ok) {
    throw new Error(`Overpass API HTTP ${res.status}`);
  }
  const json = (await res.json()) as {
    elements?: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string | undefined>;
    }>;
  };
  const elements = Array.isArray(json.elements) ? json.elements : [];
  const seen = new Set<string>();
  const stations: OsmNearbyAirport[] = [];

  for (const el of elements) {
    const elLat = el.lat ?? el.center?.lat;
    const elLng = el.lon ?? el.center?.lon;
    if (typeof elLat !== 'number' || typeof elLng !== 'number') continue;
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'] || tags.icao || tags.iata || '';
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    stations.push({
      id: `osm-air-${el.type}-${el.id}`,
      name,
      lat: elLat,
      lng: elLng,
      aerowayType: classifyOsmAerowayType(tags),
      icao: tags.icao || undefined,
      iata: tags.iata || undefined,
      operator: tags.operator || undefined,
      surface: tags.surface || undefined,
      elevationM: tags.ele || undefined,
      distanceKm: Number(haversineKm(lat, lng, elLat, elLng).toFixed(1)),
    });
  }

  stations.sort((a, b) => a.distanceKm - b.distanceKm);
  return {
    stations: stations.slice(0, 40),
    sourceUrl: 'https://overpass-api.de/',
    fetchedAt: new Date().toISOString(),
  };
}
