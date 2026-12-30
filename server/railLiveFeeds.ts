import type {
  LiveStationBoardResponse,
  NormalizedLiveDeparture,
  OsmNearbyRailStation,
  WorldRailStation,
} from '../src/data/globalAllRailTypes';

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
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

function formatClock(isoOrStr: string | null | undefined): string {
  if (!isoOrStr) return '—';
  const d = new Date(isoOrStr);
  if (Number.isNaN(d.getTime())) return String(isoOrStr);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function parseIrishRailXml(xml: string): NormalizedLiveDeparture[] {
  const blocks = xml.match(/<objStationData>[\s\S]*?<\/objStationData>/gi) || [];
  const out: NormalizedLiveDeparture[] = [];
  for (let i = 0; i < blocks.length && out.length < 24; i++) {
    const b = blocks[i];
    const code = extractXmlTag(b, 'Traincode');
    const dest = extractXmlTag(b, 'Destination');
    const origin = extractXmlTag(b, 'Origin');
    const schDep = extractXmlTag(b, 'Schdepart');
    const expDep = extractXmlTag(b, 'Expdepart');
    const schArr = extractXmlTag(b, 'Scharrival');
    const expArr = extractXmlTag(b, 'Exparrival');
    const lateRaw = Number.parseInt(extractXmlTag(b, 'Late'), 10);
    const delayMin = Number.isFinite(lateRaw) ? lateRaw : null;
    const status = extractXmlTag(b, 'Status') || (delayMin && delayMin > 0 ? `+${delayMin}m` : 'On Time');
    const trainType = extractXmlTag(b, 'Traintype') || 'Irish Rail';
    const isTerminating = !schDep || schDep === '00:00';
    out.push({
      id: `ie-${code}-${i}`,
      trainCode: code || 'IR',
      line: trainType,
      operator: 'Iarnród Éireann',
      category: trainType,
      destination: dest || 'Unknown',
      origin: origin || undefined,
      scheduledTime: isTerminating ? schArr || '—' : schDep,
      expectedTime: isTerminating ? expArr || undefined : expDep || undefined,
      delayMin,
      direction: isTerminating ? 'arrival' : 'departure',
      status,
      tractionHint: trainType.includes('DART') ? '1500 V DC Electric' : 'Diesel-Electric / DMU (1600 mm)',
    });
  }
  return out;
}

export function classifyOsmRailType(tags: Record<string, string | undefined>): string {
  const rw = (tags.railway || '').toLowerCase();
  const st = (tags.station || '').toLowerCase();
  const pub = (tags.public_transport || '').toLowerCase();
  if (st === 'subway' || tags.subway === 'yes') return 'Metro / Subway';
  if (rw === 'tram_stop' || st === 'light_rail' || tags.light_rail === 'yes') return 'Tram / Light Rail';
  if (st === 'monorail' || tags.monorail === 'yes') return 'Monorail';
  if (st === 'funicular' || tags.funicular === 'yes') return 'Funicular / Rack';
  if (rw === 'yard' || tags.landuse === 'railway') return 'Freight Yard';
  if (tags.tourism === 'attraction' || tags.historic === 'railway' || rw === 'preserved') return 'Heritage / Steam';
  if (tags.narrow_gauge === 'yes' || (tags.gauge && Number(tags.gauge) < 1200 && Number(tags.gauge) > 0)) {
    return 'Narrow-Gauge';
  }
  if (rw === 'halt') return 'Commuter / Halt';
  if (rw === 'station' || pub === 'station') return 'Heavy Rail Station';
  return 'Railway Node';
}

export async function fetchLiveStationBoard(station: WorldRailStation): Promise<LiveStationBoardResponse> {
  const fetchedAt = new Date().toISOString();
  if (!station.liveFeed) {
    return {
      stationId: station.id,
      provider: 'Published Reference Timetable',
      sourceUrl: station.officialUrl,
      live: false,
      fetchedAt,
      limitations:
        'No free keyless real-time departure API is publicly available for this operator. Displaying published reference timetable & official links (no simulated live delays).',
      departures: [],
    };
  }

  const { provider, stationId, providerLabel, sourceUrl } = station.liveFeed;
  try {
    if (provider === 'opendata_ch') {
      const url = `https://transport.opendata.ch/v1/stationboard?station=${encodeURIComponent(stationId)}&limit=18`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        stationboard?: Array<{
          name?: string;
          category?: string;
          number?: string;
          operator?: string;
          to?: string;
          stop?: {
            departure?: string;
            arrival?: string;
            delay?: number | null;
            platform?: string;
            prognosis?: { departure?: string; platform?: string };
          };
        }>;
      };
      const departures: NormalizedLiveDeparture[] = (json.stationboard || []).map((row, idx) => {
        const delay = typeof row.stop?.delay === 'number' ? row.stop.delay : null;
        const cat = row.category || 'Rail';
        const tractionHint =
          cat === 'T' || cat === 'TRAM'
            ? '600 V DC Tram'
            : cat === 'GB' || cat === 'FUN' || cat === 'BAT'
            ? 'Rack / Cable / Mountain'
            : '15 kV AC Electric / Multi-System';
        return {
          id: `ch-${row.name || idx}-${idx}`,
          trainCode: `${cat} ${row.number || ''}`.trim(),
          line: row.name || cat,
          operator: row.operator || 'SBB / Swiss Public Transit',
          category: cat,
          destination: row.to || '—',
          scheduledTime: formatClock(row.stop?.departure || row.stop?.arrival),
          expectedTime: row.stop?.prognosis?.departure ? formatClock(row.stop.prognosis.departure) : undefined,
          delayMin: delay,
          platform: row.stop?.prognosis?.platform || row.stop?.platform || undefined,
          direction: 'departure',
          status: delay && delay > 0 ? `+${delay} min` : 'On Time',
          tractionHint,
        };
      });
      return { stationId: station.id, provider: providerLabel, sourceUrl, live: true, fetchedAt, departures };
    }

    if (provider === 'entur_no') {
      const gql = `{ stopPlace(id: "${stationId.replace(/[^A-Za-z0-9:_-]/g, '')}") { name estimatedCalls(numberOfDepartures: 18) { expectedDepartureTime aimedDepartureTime realtime cancellation quay { publicCode } destinationDisplay { frontText } serviceJourney { journeyPattern { line { publicCode transportMode operator { name } } } } } } }`;
      const res = await fetch('https://api.entur.io/journey-planner/v3/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'ET-Client-Name': 'meridiandesk-georesearch',
        },
        body: JSON.stringify({ query: gql }),
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        data?: {
          stopPlace?: {
            estimatedCalls?: Array<{
              expectedDepartureTime?: string;
              aimedDepartureTime?: string;
              cancellation?: boolean;
              quay?: { publicCode?: string };
              destinationDisplay?: { frontText?: string };
              serviceJourney?: {
                journeyPattern?: {
                  line?: { publicCode?: string; transportMode?: string; operator?: { name?: string } };
                };
              };
            }>;
          };
        };
      };
      const calls = json.data?.stopPlace?.estimatedCalls || [];
      const departures: NormalizedLiveDeparture[] = calls.map((c, idx) => {
        const aimed = c.aimedDepartureTime ? new Date(c.aimedDepartureTime).getTime() : NaN;
        const exp = c.expectedDepartureTime ? new Date(c.expectedDepartureTime).getTime() : NaN;
        const delayMin = Number.isFinite(aimed) && Number.isFinite(exp) ? Math.round((exp - aimed) / 60000) : null;
        const line = c.serviceJourney?.journeyPattern?.line;
        const mode = line?.transportMode || 'rail';
        return {
          id: `no-${line?.publicCode || idx}-${idx}`,
          trainCode: line?.publicCode || mode.toUpperCase(),
          line: line?.publicCode || mode,
          operator: line?.operator?.name || 'Norwegian Rail',
          category: mode,
          destination: c.destinationDisplay?.frontText || '—',
          scheduledTime: formatClock(c.aimedDepartureTime),
          expectedTime: formatClock(c.expectedDepartureTime),
          delayMin,
          platform: c.quay?.publicCode || undefined,
          direction: 'departure',
          status: c.cancellation ? 'Cancelled' : delayMin && delayMin > 0 ? `+${delayMin} min` : 'On Time',
          tractionHint: station.id === 'no-bodo' ? 'Diesel-Electric (Non-Electrified)' : '15 kV AC Electric / Rail',
        };
      });
      return { stationId: station.id, provider: providerLabel, sourceUrl, live: true, fetchedAt, departures };
    }

    if (provider === 'digitraffic_fi') {
      const url = `https://rata.digitraffic.fi/api/v1/live-trains/station/${encodeURIComponent(
        stationId
      )}?minutes_before_departure=0&minutes_after_departure=120&minutes_before_arrival=0&minutes_after_arrival=60`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'Digitraffic-User': 'MeridianDesk/2.0',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const trains = (await res.json()) as Array<{
        trainNumber?: number;
        trainType?: string;
        trainCategory?: string;
        cancelled?: boolean;
        operatorShortCode?: string;
        timeTableRows?: Array<{
          stationShortCode?: string;
          type?: string;
          scheduledTime?: string;
          liveEstimateTime?: string;
          differenceInMinutes?: number;
          commercialTrack?: string;
        }>;
      }>;
      const departures: NormalizedLiveDeparture[] = [];
      for (const tr of trains) {
        const rows = tr.timeTableRows || [];
        const matchRow = rows.find((r) => r.stationShortCode === stationId && r.type === 'DEPARTURE')
          || rows.find((r) => r.stationShortCode === stationId);
        if (!matchRow) continue;
        const lastStation = rows[rows.length - 1]?.stationShortCode || '—';
        const firstStation = rows[0]?.stationShortCode || '—';
        const delayMin = typeof matchRow.differenceInMinutes === 'number' ? matchRow.differenceInMinutes : 0;
        departures.push({
          id: `fi-${tr.trainNumber}-${matchRow.type}`,
          trainCode: `${tr.trainType || ''} ${tr.trainNumber || ''}`.trim(),
          line: tr.trainCategory || 'VR Rail',
          operator: (tr.operatorShortCode || 'VR').toUpperCase(),
          category: tr.trainCategory || 'Rail',
          destination: lastStation,
          origin: firstStation,
          scheduledTime: formatClock(matchRow.scheduledTime),
          expectedTime: matchRow.liveEstimateTime ? formatClock(matchRow.liveEstimateTime) : undefined,
          delayMin,
          platform: matchRow.commercialTrack || undefined,
          direction: matchRow.type === 'ARRIVAL' ? 'arrival' : 'departure',
          status: tr.cancelled ? 'Cancelled' : delayMin > 0 ? `+${delayMin} min` : 'On Time',
          tractionHint:
            tr.trainCategory === 'Cargo'
              ? 'Freight (Electric/Diesel, 1524 mm)'
              : '1524 mm Broad Gauge (25 kV / Diesel)',
        });
        if (departures.length >= 20) break;
      }
      departures.sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
      return { stationId: station.id, provider: providerLabel, sourceUrl, live: true, fetchedAt, departures };
    }

    if (provider === 'tfl_uk') {
      const url = `https://api.tfl.gov.uk/StopPoint/${encodeURIComponent(stationId)}/Arrivals`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = (await res.json()) as Array<{
        id?: string;
        lineName?: string;
        modeName?: string;
        destinationName?: string;
        platformName?: string;
        expectedArrival?: string;
        timeToStation?: number;
        vehicleId?: string;
      }>;
      rows.sort((a, b) => (a.timeToStation ?? 9999) - (b.timeToStation ?? 9999));
      const departures: NormalizedLiveDeparture[] = rows.slice(0, 20).map((r, idx) => {
        const mins = typeof r.timeToStation === 'number' ? Math.max(0, Math.round(r.timeToStation / 60)) : null;
        return {
          id: `tfl-${r.id || idx}`,
          trainCode: r.vehicleId ? `UNIT ${r.vehicleId}` : (r.lineName || 'TfL').toUpperCase(),
          line: r.lineName || r.modeName || 'TfL',
          operator: 'Transport for London',
          category: r.modeName || 'tube',
          destination: r.destinationName || '—',
          scheduledTime: formatClock(r.expectedArrival),
          expectedTime: mins !== null ? (mins === 0 ? 'Due' : `${mins}m`) : undefined,
          delayMin: 0,
          platform: r.platformName || undefined,
          direction: 'arrival',
          status: mins === 0 ? 'Due Now' : mins !== null ? `In ${mins} min` : 'Live',
          tractionHint: r.modeName === 'dlr' ? 'Driverless Automated 750 V DC' : 'Electric Urban Rail',
        };
      });
      return { stationId: station.id, provider: providerLabel, sourceUrl, live: true, fetchedAt, departures };
    }

    if (provider === 'irishrail_ie') {
      const url = `https://api.irishrail.ie/realtime/realtime.asmx/getStationDataByCodeXML?StationCode=${encodeURIComponent(stationId)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      return {
        stationId: station.id,
        provider: providerLabel,
        sourceUrl,
        live: true,
        fetchedAt,
        departures: parseIrishRailXml(xml),
      };
    }
  } catch (err) {
    return {
      stationId: station.id,
      provider: providerLabel,
      sourceUrl,
      live: false,
      fetchedAt,
      limitations: `Live upstream feed temporarily unavailable (${err instanceof Error ? err.message : 'network error'}). Showing published reference schedule.`,
      departures: [],
    };
  }

  return {
    stationId: station.id,
    provider: 'Published Reference Timetable',
    sourceUrl: station.officialUrl,
    live: false,
    fetchedAt,
    departures: [],
  };
}

export async function fetchNearbyOsmRailStations(
  lat: number,
  lng: number,
  radiusKm = 18
): Promise<{ stations: OsmNearbyRailStation[]; fetchedAt: string; source: string }> {
  const rMeters = Math.max(2000, Math.min(35000, Math.round(radiusKm * 1000)));
  const ql = `[out:json][timeout:8];(node["railway"~"station|halt|tram_stop|yard"](around:${rMeters},${lat},${lng});way["railway"="yard"](around:${rMeters},${lat},${lng}););out center 60;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(ql)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'MeridianDesk-GeoResearch/2.0' },
    signal: AbortSignal.timeout(9500),
  });
  if (!res.ok) throw new Error(`Overpass API returned HTTP ${res.status}`);
  const data = (await res.json()) as {
    elements?: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  };
  const seen = new Set<string>();
  const stations: OsmNearbyRailStation[] = [];
  for (const el of data.elements || []) {
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'] || tags.ref || '';
    const elLat = el.lat ?? el.center?.lat;
    const elLng = el.lon ?? el.center?.lon;
    if (!name || typeof elLat !== 'number' || typeof elLng !== 'number') continue;
    const railType = classifyOsmRailType(tags);
    const dedupeKey = `${name.toLowerCase()}::${railType}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    stations.push({
      id: `osm-${el.type}-${el.id}`,
      name,
      lat: elLat,
      lng: elLng,
      railType,
      operator: tags.operator || tags['operator:short'] || undefined,
      gauge: tags.gauge ? `${tags.gauge} mm` : undefined,
      electrified: tags.electrified || undefined,
      network: tags.network || undefined,
      platforms: tags.platforms || undefined,
      wheelchair: tags.wheelchair || undefined,
      wikidata: tags.wikidata || undefined,
      distanceKm: Math.round(haversineKm(lat, lng, elLat, elLng) * 10) / 10,
    });
  }
  stations.sort((a, b) => a.distanceKm - b.distanceKm);
  return {
    stations: stations.slice(0, 50),
    fetchedAt: new Date().toISOString(),
    source: 'OpenStreetMap Overpass API (ODbL)',
  };
}
