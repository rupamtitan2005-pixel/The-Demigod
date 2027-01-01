/**
 * @module godsEye/infraData
 * Loaders for the real open-source datasets extracted from
 * bilawalsidhu/gods-eye-view (TeleGeography Submarine Cables CC BY-NC-SA 3.0,
 * OpenStreetMap Dams & Datacenters, OurAirports public domain) plus live
 * Launch Library 2, Open-Meteo Weather/AQ, and Photon/Nominatim search APIs.
 */

export interface TeleGeoCable {
  id: string;
  name: string;
  color: string;
  lines: Array<Array<[number, number]>>; // [lat, lon]
}

export interface GlobalDam {
  name: string;
  lat: number;
  lon: number;
  op: string;
  out: string;
}

export interface GlobalDatacenter {
  name: string;
  lat: number;
  lon: number;
  op: string;
}

export interface GlobalAirport {
  icao: string;
  iata: string;
  name: string;
  lat: number;
  lon: number;
  city: string;
  cc: string;
  elevFt: number | null;
  runways: number;
}

export interface RocketLaunch {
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
}

export interface CameraWeatherSnapshot {
  lat: number;
  lon: number;
  source: string;
  weather: {
    temperatureC: number;
    humidityPct: number;
    windKmh: number;
    windDirDeg: number;
    pressureHpa: number;
    cloudCoverPct: number;
    weatherCode: number;
  } | null;
  airQuality: {
    usAqi: number;
    pm25: number;
    pm10: number;
    no2: number;
    ozone: number;
  } | null;
}

export interface GeocodeResult {
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  source: string;
}

export interface GodEyeInfraBundle {
  cables: TeleGeoCable[];
  dams: GlobalDam[];
  datacenters: GlobalDatacenter[];
  airports: GlobalAirport[];
}

export async function fetchGodEyeInfraBundle(signal?: AbortSignal): Promise<GodEyeInfraBundle> {
  const [cablesRes, damsRes, dcsRes, airRes] = await Promise.allSettled([
    fetch('/godseye-data/cables.json', { signal }),
    fetch('/godseye-data/dams.json', { signal }),
    fetch('/godseye-data/datacenters.json', { signal }),
    fetch('/godseye-data/airports.json', { signal }),
  ]);

  const cables =
    cablesRes.status === 'fulfilled' && cablesRes.value.ok
      ? ((await cablesRes.value.json()) as TeleGeoCable[])
      : [];
  const dams =
    damsRes.status === 'fulfilled' && damsRes.value.ok
      ? ((await damsRes.value.json()) as GlobalDam[])
      : [];
  const datacenters =
    dcsRes.status === 'fulfilled' && dcsRes.value.ok
      ? ((await dcsRes.value.json()) as GlobalDatacenter[])
      : [];
  const airports =
    airRes.status === 'fulfilled' && airRes.value.ok
      ? ((await airRes.value.json()) as GlobalAirport[])
      : [];

  return { cables, dams, datacenters, airports };
}

export async function fetchGodEyeLaunches(signal?: AbortSignal): Promise<RocketLaunch[]> {
  try {
    const resp = await fetch('/api/godseye/launches', { signal });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { launches?: unknown };
    return Array.isArray(data?.launches) ? (data.launches as RocketLaunch[]) : [];
  } catch {
    return [];
  }
}

export async function fetchGodEyeWeather(
  lat: number,
  lon: number,
  signal?: AbortSignal
): Promise<CameraWeatherSnapshot | null> {
  try {
    const resp = await fetch(
      `/api/godseye/weather?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`,
      { signal }
    );
    if (!resp.ok) return null;
    return (await resp.json()) as CameraWeatherSnapshot;
  } catch {
    return null;
  }
}

export async function fetchGodEyeGeocode(
  q: string,
  signal?: AbortSignal
): Promise<GeocodeResult[]> {
  const trimmed = q.trim();
  if (trimmed.length < 2) return [];
  try {
    const resp = await fetch(`/api/godseye/geocode?q=${encodeURIComponent(trimmed)}`, { signal });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { results?: unknown };
    return Array.isArray(data?.results) ? (data.results as GeocodeResult[]) : [];
  } catch {
    return [];
  }
}
