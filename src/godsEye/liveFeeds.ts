/**
 * @module godsEye/liveFeeds
 * Real public telemetry feed loaders for the God's Eye View section.
 * Uses the app's existing live backend routes backed by free public APIs:
 * - Flights: ADSB.lol / ADSB.fi
 * - Vessels: Digitraffic AIS
 * - Satellites: Ivan Stanojevic TLE / orbital telemetry
 * - Trains: Fintraffic Digitraffic Rail GPS
 * - Earthquakes: USGS Earthquake Hazards Program GeoJSON feed
 */

export type GodEyeDomain = 'flight' | 'military' | 'vessel' | 'satellite' | 'train' | 'earthquake';

export interface GodEyeTrack {
  id: string;
  callsign: string;
  type: 'flight' | 'vessel' | 'satellite' | 'train';
  military: boolean;
  lat: number;
  lng: number;
  heading: number;
  speedKnots: number;
  altitudeMeters: number;
  organization: string;
  routeLabel: string;
  source: string;
  status: string;
  path: Array<{ lat: number; lng: number }>;
}

export interface GodEyeQuake {
  id: string;
  title: string;
  mag: number;
  lat: number;
  lng: number;
  depthKm: number;
  timeUtc: string;
  url: string;
}

export interface GodEyeFeedSnapshot {
  fetchedAt: string;
  tracks: GodEyeTrack[];
  earthquakes: GodEyeQuake[];
  counts: {
    flights: number;
    militaryFlights: number;
    vessels: number;
    satellites: number;
    trains: number;
    earthquakes: number;
  };
  feedStatus: Record<string, string>;
}

export async function fetchGodEyeFeeds(signal?: AbortSignal): Promise<GodEyeFeedSnapshot> {
  const [tracksRes, hazardsRes] = await Promise.allSettled([
    fetch('/api/live/tracks', { signal }),
    fetch('/api/live/hazards', { signal }),
  ]);

  let tracks: GodEyeTrack[] = [];
  let feedStatus: Record<string, string> = {};
  let counts = {
    flights: 0,
    militaryFlights: 0,
    vessels: 0,
    satellites: 0,
    trains: 0,
    earthquakes: 0,
  };

  if (tracksRes.status === 'fulfilled' && tracksRes.value.ok) {
    const data = await tracksRes.value.json();
    const rawTracks = Array.isArray(data?.tracks) ? data.tracks : [];
    tracks = rawTracks
      .map((t: Record<string, unknown>): GodEyeTrack | null => {
        const lat = Number(t.lat);
        const lng = Number(t.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const rawType = String(t.type || 'flight').toLowerCase();
        const type: GodEyeTrack['type'] =
          rawType === 'vessel'
            ? 'vessel'
            : rawType === 'satellite'
            ? 'satellite'
            : rawType === 'train'
            ? 'train'
            : 'flight';
        const rawPath = Array.isArray(t.path) ? t.path : [];
        const path = rawPath
          .map((p: Record<string, unknown>) => ({
            lat: Number(p?.lat),
            lng: Number(p?.lng),
          }))
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
        return {
          id: String(t.id || `${type}-${lat.toFixed(3)}-${lng.toFixed(3)}`),
          callsign: String(t.callsign || 'UNKNOWN'),
          type,
          military: Boolean(t.military),
          lat,
          lng,
          heading: Number.isFinite(Number(t.heading)) ? Number(t.heading) : 0,
          speedKnots: Number.isFinite(Number(t.speedKnots)) ? Number(t.speedKnots) : 0,
          altitudeMeters: Number.isFinite(Number(t.altitudeMeters)) ? Number(t.altitudeMeters) : 0,
          organization: String(t.organization || t.originCountry || ''),
          routeLabel: String(t.routeLabel || ''),
          source: String(t.source || 'Live Public Feed'),
          status: String(t.status || 'Live'),
          path,
        };
      })
      .filter((t: GodEyeTrack | null): t is GodEyeTrack => t !== null);

    counts.flights = tracks.filter((t) => t.type === 'flight').length;
    counts.militaryFlights = tracks.filter((t) => t.type === 'flight' && t.military).length;
    counts.vessels = tracks.filter((t) => t.type === 'vessel').length;
    counts.satellites = tracks.filter((t) => t.type === 'satellite').length;
    counts.trains = tracks.filter((t) => t.type === 'train').length;
    if (data?.feedStatus && typeof data.feedStatus === 'object') {
      feedStatus = data.feedStatus as Record<string, string>;
    }
  }

  let earthquakes: GodEyeQuake[] = [];
  if (hazardsRes.status === 'fulfilled' && hazardsRes.value.ok) {
    const hData = await hazardsRes.value.json();
    const rawQuakes = Array.isArray(hData?.earthquakes) ? hData.earthquakes : [];
    earthquakes = rawQuakes
      .map((q: Record<string, unknown>): GodEyeQuake | null => {
        const lat = Number(q.lat);
        const lng = Number(q.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        return {
          id: String(q.id || `eq-${lat.toFixed(2)}-${lng.toFixed(2)}`),
          title: String(q.title || 'Seismic Event'),
          mag: Number.isFinite(Number(q.mag)) ? Number(q.mag) : 0,
          lat,
          lng,
          depthKm: Number.isFinite(Number(q.depthKm)) ? Number(q.depthKm) : 0,
          timeUtc: String(q.timeUtc || ''),
          url: String(q.url || ''),
        };
      })
      .filter((q: GodEyeQuake | null): q is GodEyeQuake => q !== null);
    counts.earthquakes = earthquakes.length;
  }

  return {
    fetchedAt: new Date().toISOString(),
    tracks,
    earthquakes,
    counts,
    feedStatus,
  };
}

export interface GodEyeEvent {
  id: string;
  title: string;
  category: string;
  lat: number;
  lng: number;
  date: string;
  url: string;
}

export interface GodEyeRadioStation {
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
}

export async function fetchGodEyeEvents(signal?: AbortSignal): Promise<GodEyeEvent[]> {
  const resp = await fetch('/api/godseye/events', { signal });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { events?: unknown };
  const raw = Array.isArray(data?.events) ? data.events : [];
  return raw
    .map((ev: Record<string, unknown>): GodEyeEvent | null => {
      const lat = Number(ev.lat);
      const lng = Number(ev.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        id: String(ev.id || `ev-${lat.toFixed(2)}-${lng.toFixed(2)}`),
        title: String(ev.title || 'Active Hazard'),
        category: String(ev.category || 'Event'),
        lat,
        lng,
        date: String(ev.date || ''),
        url: String(ev.url || ''),
      };
    })
    .filter((e): e is GodEyeEvent => e !== null);
}

export async function fetchGodEyeRadio(
  country?: string,
  signal?: AbortSignal
): Promise<GodEyeRadioStation[]> {
  const qs = country ? `?country=${encodeURIComponent(country)}` : '';
  const resp = await fetch(`/api/godseye/radio${qs}`, { signal });
  if (!resp.ok) return [];
  const data = (await resp.json()) as { stations?: unknown };
  const raw = Array.isArray(data?.stations) ? data.stations : [];
  return raw
    .map((s: Record<string, unknown>): GodEyeRadioStation | null => {
      const url = String(s.url || '').trim();
      if (!url.startsWith('https://')) return null;
      const lat = s.lat === null || s.lat === undefined ? null : Number(s.lat);
      const lng = s.lng === null || s.lng === undefined ? null : Number(s.lng);
      return {
        id: String(s.id || url),
        name: String(s.name || 'Live Stream'),
        country: String(s.country || 'International'),
        countryCode: String(s.countryCode || ''),
        tags: String(s.tags || ''),
        url,
        bitrate: Number.isFinite(Number(s.bitrate)) ? Number(s.bitrate) : 0,
        codec: String(s.codec || 'MP3'),
        lat: lat !== null && Number.isFinite(lat) ? lat : null,
        lng: lng !== null && Number.isFinite(lng) ? lng : null,
      };
    })
    .filter((s): s is GodEyeRadioStation => s !== null);
}

/** Convert latitude/longitude + altitude above unit sphere into Three.js Cartesian coordinates. */
export function latLonToVec3(latDeg: number, lonDeg: number, radius: number): [number, number, number] {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return [x, y, z];
}

/** Format decimal degrees into compact cockpit DMS-style readout. */
export function formatLatLonHud(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${latDir}  ${Math.abs(lon).toFixed(4)}°${lonDir}`;
}

/** Approximate sub-solar longitude for current UTC time for real terminator shading. */
export function getSubSolarPosition(date: Date = new Date()): { lat: number; lon: number } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 0));
  const dayOfYear = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  const declination = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const utcHours =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const lon = ((12 - utcHours) * 15 + 540) % 360 - 180;
  return { lat: declination, lon };
}

/**
 * Great-circle dead reckoning for smooth 60fps live asset motion between API polls.
 * Applies a subtle tactical time acceleration factor so movement is visually legible
 * on a global scale while keeping accurate headings and relative domain speeds.
 */
export function advanceTrackPosition(
  latDeg: number,
  lonDeg: number,
  headingDeg: number,
  speedKnots: number,
  dtSeconds: number,
  domain: GodEyeTrack['type']
): { lat: number; lng: number } {
  const clampedDt = Math.max(0, Math.min(0.25, dtSeconds));
  if (clampedDt === 0) return { lat: latDeg, lng: lonDeg };

  const defaultKnots =
    domain === 'satellite' ? 14_500 : domain === 'flight' ? 460 : domain === 'train' ? 70 : 16;
  const effectiveKnots = speedKnots > 0 ? speedKnots : defaultKnots;
  // Scale factor keeps orbital motion graceful at global zoom without warping across the screen.
  const accel =
    domain === 'satellite' ? 4 : domain === 'flight' ? 14 : domain === 'train' ? 28 : 48;
  const metersPerSec = effectiveKnots * 0.514444;
  const angularDist = (metersPerSec * clampedDt * accel) / 6_371_000;

  const lat1 = (latDeg * Math.PI) / 180;
  const lon1 = (lonDeg * Math.PI) / 180;
  const brng = (headingDeg * Math.PI) / 180;

  const sinLat2 =
    Math.sin(lat1) * Math.cos(angularDist) +
    Math.cos(lat1) * Math.sin(angularDist) * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2)
    );

  const outLat = Math.max(-84, Math.min(84, (lat2 * 180) / Math.PI));
  const outLon = (((lon2 * 180) / Math.PI + 540) % 360) - 180;
  return { lat: outLat, lng: outLon };
}

/** Destination point on a sphere given start lat/lon, bearing (deg), and angular distance (deg). */
export function destinationPoint(
  latDeg: number,
  lonDeg: number,
  bearingDeg: number,
  distanceDeg: number
): { lat: number; lng: number } {
  const d = (distanceDeg * Math.PI) / 180;
  const lat1 = (latDeg * Math.PI) / 180;
  const lon1 = (lonDeg * Math.PI) / 180;
  const b = (bearingDeg * Math.PI) / 180;
  const sinLat2 = Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(b) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return {
    lat: Math.max(-84, Math.min(84, (lat2 * 180) / Math.PI)),
    lng: (((lon2 * 180) / Math.PI + 540) % 360) - 180,
  };
}

export interface PilotCameraPose {
  cameraPos: [number, number, number];
  lookAt: [number, number, number];
  up: [number, number, number];
}

/**
 * Compute camera position, target lookAt, and local horizon up-vector for
 * God's Eye View's Pilot (first-person cockpit), Chase, and Overhead lock modes.
 */
export function computePilotCameraPose(
  latDeg: number,
  lonDeg: number,
  headingDeg: number,
  trackAltOffset: number,
  mode: 'pilot' | 'chase' | 'overhead',
  globeRadius = 1.0
): PilotCameraPose {
  const normal = latLonToVec3(latDeg, lonDeg, 1);

  if (mode === 'overhead') {
    const camR = globeRadius + trackAltOffset + 0.52;
    return {
      cameraPos: latLonToVec3(latDeg, lonDeg, camR),
      lookAt: latLonToVec3(latDeg, lonDeg, globeRadius),
      up: [0, 1, 0],
    };
  }

  if (mode === 'chase') {
    const behind = destinationPoint(latDeg, lonDeg, (headingDeg + 180) % 360, 10.5);
    const ahead = destinationPoint(latDeg, lonDeg, headingDeg, 6.0);
    return {
      cameraPos: latLonToVec3(behind.lat, behind.lng, globeRadius + trackAltOffset + 0.14),
      lookAt: latLonToVec3(ahead.lat, ahead.lng, globeRadius + trackAltOffset * 0.5),
      up: normal,
    };
  }

  // Pilot / Cockpit first-person view looking forward over Earth's curved horizon
  const eyePt = destinationPoint(latDeg, lonDeg, headingDeg, 0.25);
  const horizonPt = destinationPoint(latDeg, lonDeg, headingDeg, 18.0);
  const camR = globeRadius + Math.max(0.055, trackAltOffset + 0.032);
  return {
    cameraPos: latLonToVec3(eyePt.lat, eyePt.lng, camR),
    lookAt: latLonToVec3(horizonPt.lat, horizonPt.lng, globeRadius + 0.015),
    up: normal,
  };
}

