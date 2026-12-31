import type {
  EntityLink,
  EntityType,
  HistoricalObservation,
  IntelEntity,
  MapPin,
  MapPinCategory,
} from '../types/intel';
import type { ChangeDetectionBenchmark } from '../data/gisFeatureCatalog';
import type { RealTimeAsset } from '../components/MapWorkspace';
import { haversineDistanceKm, initialBearingDeg } from './geo';

/* ============================================================================
 * 1. DRAG-AND-DROP ONTOLOGY INTEGRATION
 * ========================================================================== */

export type OntologyCategoryGroup = 'person' | 'vehicle' | 'facility' | 'event';

export interface OntologyArchetype {
  id: string;
  label: string;
  subtitle: string;
  group: OntologyCategoryGroup;
  entityType: EntityType;
  pinCategory: MapPinCategory;
  defaultRelation: string;
  color: string;
  defaultNotes: string;
}

export interface OntologyDragPayload {
  kind: 'archetype' | 'existing-entity';
  archetypeId?: string;
  entityId?: string;
  label: string;
  group: OntologyCategoryGroup;
  entityType: EntityType;
  pinCategory: MapPinCategory;
  defaultRelation: string;
  notes: string;
  lat?: number;
  lng?: number;
}

export interface SpatialOntologyEdge {
  linkId: string;
  fromEntityId: string;
  toEntityId: string;
  fromName: string;
  toName: string;
  relationship: string;
  confidence: EntityLink['confidence'];
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
}

export const ONTOLOGY_ARCHETYPES: OntologyArchetype[] = [
  // People
  {
    id: 'person-liaison',
    label: 'Field Liaison / Contact',
    subtitle: 'HUMINT or port logistics officer',
    group: 'person',
    entityType: 'Person',
    pinCategory: 'Meeting Point',
    defaultRelation: 'OBSERVED_AT',
    color: '#0D9488',
    defaultNotes: 'Geolocated human point of contact logged via ontology drop.',
  },
  {
    id: 'person-broker',
    label: 'Ship / Freight Broker',
    subtitle: 'Chartering & customs intermediary',
    group: 'person',
    entityType: 'Person',
    pinCategory: 'Observation',
    defaultRelation: 'OPERATES',
    color: '#0F766E',
    defaultNotes: 'Commercial intermediary associated with vessel or cargo routing.',
  },
  {
    id: 'person-inspector',
    label: 'Port / Customs Inspector',
    subtitle: 'Regulatory clearance official',
    group: 'person',
    entityType: 'Person',
    pinCategory: 'Observation',
    defaultRelation: 'COMMANDS',
    color: '#115E59',
    defaultNotes: 'Inspection authority linked to terminal clearance timings.',
  },
  // Vehicles
  {
    id: 'vehicle-vessel',
    label: 'Cargo / Tanker Vessel',
    subtitle: 'Merchant AIS track or STS shuttle',
    group: 'vehicle',
    entityType: 'Vessel',
    pinCategory: 'Maritime',
    defaultRelation: 'DOCKED_AT',
    color: '#0284C7',
    defaultNotes: 'Maritime surface vessel placed onto case operating picture.',
  },
  {
    id: 'vehicle-aircraft',
    label: 'Cargo / Recon Aircraft',
    subtitle: 'Heavy lift or maritime patrol flight',
    group: 'vehicle',
    entityType: 'Infrastructure',
    pinCategory: 'Aviation',
    defaultRelation: 'TRANSITED',
    color: '#D97706',
    defaultNotes: 'Airborne platform tracked across transit corridor.',
  },
  {
    id: 'vehicle-rail-consist',
    label: 'Freight Rail Consist',
    subtitle: 'Intermodal container / bulk train',
    group: 'vehicle',
    entityType: 'Infrastructure',
    pinCategory: 'Trade Route',
    defaultRelation: 'TRANSITED',
    color: '#059669',
    defaultNotes: 'Inland intermodal rail consist connecting port terminal and hinterland.',
  },
  // Facilities
  {
    id: 'facility-terminal',
    label: 'Port / Logistics Terminal',
    subtitle: 'Deep-water berth, yard, or bonded hub',
    group: 'facility',
    entityType: 'Infrastructure',
    pinCategory: 'Facility',
    defaultRelation: 'SUPPLIES',
    color: '#1D4ED8',
    defaultNotes: 'Fixed transshipment or storage facility pinned via ontology workbench.',
  },
  {
    id: 'facility-radar',
    label: 'Radar / Comms Station',
    subtitle: 'AIS receiver, cable landing, or sensor',
    group: 'facility',
    entityType: 'Infrastructure',
    pinCategory: 'Infrastructure',
    defaultRelation: 'OBSERVED_AT',
    color: '#4338CA',
    defaultNotes: 'Sensor, coastal radar, or telecommunications landing site.',
  },
  {
    id: 'facility-depot',
    label: 'Energy / Industrial Plant',
    subtitle: 'Refinery, tank farm, or substation',
    group: 'facility',
    entityType: 'Organization',
    pinCategory: 'Energy',
    defaultRelation: 'SUPPLIES',
    color: '#7C3AED',
    defaultNotes: 'Industrial or energy generation/storage installation.',
  },
  // Events
  {
    id: 'event-sts-transfer',
    label: 'Ship-to-Ship Transfer',
    subtitle: 'Dark anchorage bunker or cargo relay',
    group: 'event',
    entityType: 'Event',
    pinCategory: 'Maritime',
    defaultRelation: 'CO_LOCATED',
    color: '#DC2626',
    defaultNotes: 'Suspected maritime rendezvous / lightering event observed within AOI.',
  },
  {
    id: 'event-construction',
    label: 'Construction / Earthwork',
    subtitle: 'Reclamation, runway, or berth expansion',
    group: 'event',
    entityType: 'Event',
    pinCategory: 'Infrastructure',
    defaultRelation: 'CONSTRUCTED_AT',
    color: '#EA580C',
    defaultNotes: 'Multi-date optical change detection event at engineered site.',
  },
  {
    id: 'event-anomaly',
    label: 'Anomaly / Chokepoint Alert',
    subtitle: 'Loitering, diversion, or queue spike',
    group: 'event',
    entityType: 'Event',
    pinCategory: 'Observation',
    defaultRelation: 'OBSERVED_AT',
    color: '#B91C1C',
    defaultNotes: 'Geotemporal anomaly flagged by analyst review.',
  },
];

export const ONTOLOGY_RELATIONSHIP_PRESETS = [
  'OBSERVED_AT',
  'OPERATES',
  'DOCKED_AT',
  'TRANSITED',
  'COMMANDS',
  'SUPPLIES',
  'CONSTRUCTED_AT',
  'CO_LOCATED',
  'LINKED_TO',
] as const;

export function classifyEntityOntologyGroup(ent: Pick<IntelEntity, 'type' | 'entitySubtype'>): OntologyCategoryGroup {
  if (ent.entitySubtype === 'person' || ent.type === 'Person') return 'person';
  if (ent.entitySubtype === 'vehicle' || ent.type === 'Vessel') return 'vehicle';
  if (ent.entitySubtype === 'event' || ent.type === 'Event') return 'event';
  return 'facility';
}

export function suggestOntologyRelationship(
  fromGroup: OntologyCategoryGroup,
  toGroup: OntologyCategoryGroup
): string {
  if (fromGroup === 'person' && toGroup === 'vehicle') return 'OPERATES';
  if (fromGroup === 'person' && toGroup === 'facility') return 'OBSERVED_AT';
  if (fromGroup === 'person' && toGroup === 'event') return 'OBSERVED_AT';
  if (fromGroup === 'vehicle' && toGroup === 'facility') return 'DOCKED_AT';
  if (fromGroup === 'vehicle' && toGroup === 'event') return 'CO_LOCATED';
  if (fromGroup === 'facility' && toGroup === 'event') return 'CONSTRUCTED_AT';
  if (fromGroup === 'facility' && toGroup === 'facility') return 'SUPPLIES';
  return 'LINKED_TO';
}

/**
 * Exact inverse Web Mercator (EPSG:3857, 256px tile baseline) projection.
 * Converts cursor drop offset inside a map viewport centered at `center` and `zoom`
 * into WGS-84 latitude / longitude.
 */
export function screenPointToLatLng(
  offsetX: number,
  offsetY: number,
  viewportWidth: number,
  viewportHeight: number,
  center: { lat: number; lng: number },
  zoom: number
): { lat: number; lng: number } {
  const safeW = Math.max(1, viewportWidth);
  const safeH = Math.max(1, viewportHeight);
  const scale = 256 * Math.pow(2, Math.max(1, Math.min(20, zoom)));
  const clampedCenterLat = Math.max(-85, Math.min(85, center.lat));
  const sinCenter = Math.sin((clampedCenterLat * Math.PI) / 180);
  const centerWorldX = ((center.lng + 180) / 360) * scale;
  const centerWorldY = (0.5 - Math.log((1 + sinCenter) / (1 - sinCenter)) / (4 * Math.PI)) * scale;

  const targetWorldX = centerWorldX + (offsetX - safeW / 2);
  const targetWorldY = Math.max(0.0001, Math.min(scale - 0.0001, centerWorldY + (offsetY - safeH / 2)));

  const rawLng = (targetWorldX / scale) * 360 - 180;
  const lng = ((((rawLng + 180) % 360) + 360) % 360) - 180;
  const n = Math.PI - (2 * Math.PI * targetWorldY) / scale;
  const lat = Math.max(-85, Math.min(85, (180 / Math.PI) * Math.atan(Math.sinh(n))));

  return {
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
  };
}

export function resolveSpatialOntologyEdges(
  entities: IntelEntity[],
  links: EntityLink[],
  pins: MapPin[]
): SpatialOntologyEdge[] {
  const coordByEntityId = new Map<string, { lat: number; lng: number; name: string }>();
  for (const ent of entities) {
    if (typeof ent.lat === 'number' && typeof ent.lng === 'number' && Number.isFinite(ent.lat) && Number.isFinite(ent.lng)) {
      coordByEntityId.set(ent.id, { lat: ent.lat, lng: ent.lng, name: ent.name });
      continue;
    }
    const lowerName = ent.name.trim().toLowerCase();
    const matchedPin = pins.find(
      (p) =>
        p.title.trim().toLowerCase() === lowerName ||
        p.title.toLowerCase().includes(lowerName)
    );
    if (matchedPin) {
      coordByEntityId.set(ent.id, { lat: matchedPin.lat, lng: matchedPin.lng, name: ent.name });
    }
  }

  const edges: SpatialOntologyEdge[] = [];
  for (const lnk of links) {
    const from = coordByEntityId.get(lnk.fromId);
    const to = coordByEntityId.get(lnk.toId);
    if (!from || !to) continue;
    edges.push({
      linkId: lnk.id,
      fromEntityId: lnk.fromId,
      toEntityId: lnk.toId,
      fromName: from.name,
      toName: to.name,
      relationship: lnk.relationship,
      confidence: lnk.confidence,
      fromLat: from.lat,
      fromLng: from.lng,
      toLat: to.lat,
      toLng: to.lng,
    });
  }
  return edges;
}

/* ============================================================================
 * 2. GEOTEMPORAL ANALYSIS, TRACK INTERPOLATION & ANOMALY DETECTION
 * ========================================================================== */

export type GeotemporalMode = 'track_72h' | 'eo_decade';

export interface GeotemporalAnomaly {
  id: string;
  kind: 'vessel_loitering' | 'construction_change';
  title: string;
  subject: string;
  severity: 'High' | 'Elevated' | 'Moderate';
  lat: number;
  lng: number;
  peakMs: number;
  startMs: number;
  endMs: number;
  dwellHours?: number;
  dispersionKm?: number;
  avgSpeedKnots?: number;
  progressPct?: number;
  summary: string;
  source: string;
}

interface TemporalKeyframe {
  lat: number;
  lng: number;
  ms: number;
}

export function buildNormalizedKeyframes(
  asset: RealTimeAsset,
  windowStartMs: number,
  windowEndMs: number
): TemporalKeyframe[] {
  if (asset.waypoints && asset.waypoints.length >= 2) {
    const parsed = asset.waypoints
      .map((wp) => ({
        lat: wp.lat,
        lng: wp.lng,
        ms: Date.parse(wp.timestamp),
      }))
      .filter((k) => Number.isFinite(k.ms))
      .sort((a, b) => a.ms - b.ms);
    if (parsed.length >= 2) return parsed;
  }

  const pts =
    asset.trail && asset.trail.length >= 2
      ? asset.trail
      : [{ lat: asset.lat, lng: asset.lng }];

  const endMs = Number.isFinite(Date.parse(asset.lastPingIso))
    ? Date.parse(asset.lastPingIso)
    : windowEndMs;
  const span = Math.max(3_600_000, Math.min(endMs - windowStartMs, 72 * 3_600_000));
  const startMs = endMs - span;

  if (pts.length === 1) {
    return [{ lat: pts[0].lat, lng: pts[0].lng, ms: endMs }];
  }

  return pts.map((pt, idx) => ({
    lat: pt.lat,
    lng: pt.lng,
    ms: Math.round(startMs + (idx / Math.max(1, pts.length - 1)) * span),
  }));
}

export function interpolateAssetAtTime(
  asset: RealTimeAsset,
  cursorMs: number,
  windowStartMs: number,
  windowEndMs: number
): RealTimeAsset {
  const keyframes = buildNormalizedKeyframes(asset, windowStartMs, windowEndMs);
  if (keyframes.length === 0) return asset;

  if (cursorMs <= keyframes[0].ms) {
    const heading =
      keyframes.length >= 2
        ? Math.round(
            initialBearingDeg(
              { lat: keyframes[0].lat, lng: keyframes[0].lng },
              { lat: keyframes[1].lat, lng: keyframes[1].lng }
            )
          )
        : asset.heading;
    return {
      ...asset,
      lat: keyframes[0].lat,
      lng: keyframes[0].lng,
      heading,
      trail: [{ lat: keyframes[0].lat, lng: keyframes[0].lng }],
    };
  }

  const last = keyframes[keyframes.length - 1];
  if (cursorMs >= last.ms) {
    return {
      ...asset,
      lat: last.lat,
      lng: last.lng,
      trail: keyframes.map((k) => ({ lat: k.lat, lng: k.lng })),
    };
  }

  for (let i = 0; i < keyframes.length - 1; i++) {
    const a = keyframes[i];
    const b = keyframes[i + 1];
    if (cursorMs >= a.ms && cursorMs <= b.ms) {
      const dt = Math.max(1, b.ms - a.ms);
      const t = (cursorMs - a.ms) / dt;
      const lat = a.lat + (b.lat - a.lat) * t;
      const lng = a.lng + (b.lng - a.lng) * t;
      const legKm = haversineDistanceKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
      const instKnots = legKm > 0.005 ? Number(((legKm / 1.852) / (dt / 3_600_000)).toFixed(1)) : asset.speedKnots;
      const heading =
        legKm > 0.02
          ? Math.round(initialBearingDeg({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }))
          : asset.heading;
      const trimmedTrail = keyframes
        .slice(0, i + 1)
        .map((k) => ({ lat: k.lat, lng: k.lng }))
        .concat([{ lat, lng }]);

      return {
        ...asset,
        lat: Number(lat.toFixed(5)),
        lng: Number(lng.toFixed(5)),
        heading,
        speedKnots: Number.isFinite(instKnots) ? instKnots : asset.speedKnots,
        trail: trimmedTrail,
      };
    }
  }

  return asset;
}

/**
 * Deterministic 72-hour maritime AIS benchmark tracks (zero paid API cost)
 * representing realistic chokepoint loitering vs steady liner transit patterns.
 */
export function buildGeotemporalMaritimeBenchmarks(nowMs: number): RealTimeAsset[] {
  const hr = 3_600_000;
  const iso = (offsetHrs: number) => new Date(nowMs + offsetHrs * hr).toISOString();

  // 1. Dark anchorage loitering pattern off Laconian Gulf (Greece)
  const laconianPts: Array<{ lat: number; lng: number; h: number; label: string }> = [
    { lat: 36.22, lng: 22.38, h: -68, label: 'Inbound Mediterranean track' },
    { lat: 36.38, lng: 22.64, h: -58, label: 'Entering Laconian Gulf anchorage' },
    { lat: 36.44, lng: 22.71, h: -46, label: 'Slow drift phase A' },
    { lat: 36.41, lng: 22.76, h: -36, label: 'Rendezvous drift leg B' },
    { lat: 36.45, lng: 22.73, h: -24, label: 'Reverse course STS hold' },
    { lat: 36.42, lng: 22.69, h: -14, label: 'Low-speed orbit loop' },
    { lat: 36.44, lng: 22.72, h: -4, label: 'Extended anchorage linger' },
    { lat: 36.36, lng: 22.84, h: 0, label: 'Departure eastbound leg' },
  ];

  // 2. Outer OPL Singapore / Malacca Strait slow loitering shuttle
  const malaccaPts: Array<{ lat: number; lng: number; h: number; label: string }> = [
    { lat: 1.54, lng: 104.22, h: -64, label: 'South China Sea approach' },
    { lat: 1.48, lng: 104.48, h: -52, label: 'East OPL holding sector' },
    { lat: 1.51, lng: 104.53, h: -40, label: 'Drifting at 1.4 kt' },
    { lat: 1.47, lng: 104.51, h: -28, label: 'Counter-loop holding pattern' },
    { lat: 1.50, lng: 104.55, h: -16, label: 'Extended bunkering linger' },
    { lat: 1.46, lng: 104.52, h: -6, label: 'Anchor weigh prep' },
    { lat: 1.38, lng: 104.35, h: 0, label: 'Re-entering TSS westbound' },
  ];

  // 3. Hormuz / Gulf of Oman drifting tanker loop
  const hormuzPts: Array<{ lat: number; lng: number; h: number; label: string }> = [
    { lat: 25.18, lng: 57.15, h: -60, label: 'Gulf of Oman inbound' },
    { lat: 25.44, lng: 56.92, h: -48, label: 'Fujairah outer hold entry' },
    { lat: 25.48, lng: 56.88, h: -34, label: 'Slow drift north' },
    { lat: 25.43, lng: 56.91, h: -20, label: 'Heading reversal hold' },
    { lat: 25.47, lng: 56.89, h: -8, label: 'Continued loitering' },
    { lat: 25.55, lng: 56.78, h: 0, label: 'Transit toward Strait of Hormuz' },
  ];

  const makeAsset = (
    id: string,
    callsign: string,
    mmsi: string,
    mission: string,
    pts: Array<{ lat: number; lng: number; h: number; label: string }>
  ): RealTimeAsset => {
    const last = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    return {
      id,
      callsign,
      type: 'Vessel',
      lat: last.lat,
      lng: last.lng,
      heading: Math.round(
        initialBearingDeg({ lat: prev.lat, lng: prev.lng }, { lat: last.lat, lng: last.lng })
      ),
      speedKnots: 2.1,
      mission,
      status: 'Surveillance',
      lastPingIso: iso(last.h),
      mmsi,
      originCountry: 'AIS Track Pattern (72h Window)',
      source: 'Geotemporal AIS Track Archive',
      verifiedLive: false,
      waypoints: pts.map((p) => ({
        lat: p.lat,
        lng: p.lng,
        timestamp: iso(p.h),
        label: p.label,
      })),
      trail: pts.map((p) => ({ lat: p.lat, lng: p.lng })),
    };
  };

  return [
    makeAsset(
      'gt-ais-laconian-1',
      'MV KRONOS-IV',
      '636091842',
      'Dark STS Zone · Laconian Gulf Outer Anchorage',
      laconianPts
    ),
    makeAsset(
      'gt-ais-malacca-2',
      'MT SULAWESI PRIDE',
      '525019483',
      'East OPL Singapore · Bunkering Hold Pattern',
      malaccaPts
    ),
    makeAsset(
      'gt-ais-hormuz-3',
      'MV CASPIAN RUNNER',
      '357284910',
      'Gulf of Oman · Fujairah Outer Drift Zone',
      hormuzPts
    ),
  ];
}

/**
 * Flags maritime tracks showing sustained low-speed dwelling or course reversals:
 * centroid dispersion <= 22 km over >= 4 hours with avg speed <= 5.5 kt or sinuosity >= 2.1.
 */
export function detectVesselLoiteringAnomalies(
  assets: RealTimeAsset[],
  windowStartMs: number,
  windowEndMs: number
): GeotemporalAnomaly[] {
  const anomalies: GeotemporalAnomaly[] = [];

  for (const asset of assets) {
    if (asset.type !== 'Vessel') continue;
    const rawKf = buildNormalizedKeyframes(asset, windowStartMs, windowEndMs);
    if (rawKf.length < 4) continue;
    const maxSamples = 24;
    const kf =
      rawKf.length > maxSamples
        ? Array.from({ length: maxSamples }, (_, idx) =>
            rawKf[Math.round((idx / (maxSamples - 1)) * (rawKf.length - 1))]
          )
        : rawKf;

    // Evaluate sliding window of inner points (>= 4h duration)
    let bestDwell: {
      startMs: number;
      endMs: number;
      lat: number;
      lng: number;
      dispersionKm: number;
      dwellHours: number;
      avgSpeedKnots: number;
      reversals: number;
      sinuosity: number;
    } | null = null;

    for (let i = 0; i < kf.length - 3; i++) {
      for (let j = i + 3; j < kf.length; j++) {
        const seg = kf.slice(i, j + 1);
        const dwellHours = (seg[seg.length - 1].ms - seg[0].ms) / 3_600_000;
        if (dwellHours < 4) continue;

        const meanLat = seg.reduce((s, p) => s + p.lat, 0) / seg.length;
        const meanLng = seg.reduce((s, p) => s + p.lng, 0) / seg.length;
        let maxR = 0;
        let totalKm = 0;
        let reversals = 0;
        let prevBearing: number | null = null;

        for (let k = 0; k < seg.length; k++) {
          const r = haversineDistanceKm(
            { lat: meanLat, lng: meanLng },
            { lat: seg[k].lat, lng: seg[k].lng }
          );
          if (r > maxR) maxR = r;
          if (k > 0) {
            const leg = haversineDistanceKm(
              { lat: seg[k - 1].lat, lng: seg[k - 1].lng },
              { lat: seg[k].lat, lng: seg[k].lng }
            );
            totalKm += leg;
            if (leg > 0.05) {
              const b = initialBearingDeg(
                { lat: seg[k - 1].lat, lng: seg[k - 1].lng },
                { lat: seg[k].lat, lng: seg[k].lng }
              );
              if (prevBearing !== null) {
                const diff = Math.abs(((b - prevBearing + 540) % 360) - 180);
                if (diff >= 115) reversals += 1;
              }
              prevBearing = b;
            }
          }
        }

        const netKm = Math.max(
          0.1,
          haversineDistanceKm(
            { lat: seg[0].lat, lng: seg[0].lng },
            { lat: seg[seg.length - 1].lat, lng: seg[seg.length - 1].lng }
          )
        );
        const sinuosity = totalKm / netKm;
        const avgSpeedKnots = (totalKm / 1.852) / dwellHours;

        const qualifies =
          maxR <= 22 && (avgSpeedKnots <= 5.5 || sinuosity >= 2.1 || reversals >= 1);

        if (qualifies && (!bestDwell || dwellHours > bestDwell.dwellHours)) {
          bestDwell = {
            startMs: seg[0].ms,
            endMs: seg[seg.length - 1].ms,
            lat: Number(meanLat.toFixed(4)),
            lng: Number(meanLng.toFixed(4)),
            dispersionKm: Number(maxR.toFixed(1)),
            dwellHours: Number(dwellHours.toFixed(1)),
            avgSpeedKnots: Number(avgSpeedKnots.toFixed(1)),
            reversals,
            sinuosity: Number(sinuosity.toFixed(2)),
          };
        }
      }
    }

    if (bestDwell) {
      const severity: GeotemporalAnomaly['severity'] =
        bestDwell.dwellHours >= 18 || bestDwell.reversals >= 2 ? 'High' : 'Elevated';
      anomalies.push({
        id: `anom-loiter-${asset.id}`,
        kind: 'vessel_loitering',
        title: `Vessel Loitering: ${asset.callsign}`,
        subject: asset.mission || asset.originCountry || 'Maritime Track',
        severity,
        lat: bestDwell.lat,
        lng: bestDwell.lng,
        peakMs: Math.round((bestDwell.startMs + bestDwell.endMs) / 2),
        startMs: bestDwell.startMs,
        endMs: bestDwell.endMs,
        dwellHours: bestDwell.dwellHours,
        dispersionKm: bestDwell.dispersionKm,
        avgSpeedKnots: bestDwell.avgSpeedKnots,
        summary: `Anchored/drifted ${bestDwell.dwellHours}h inside ${bestDwell.dispersionKm} km radius (avg ${bestDwell.avgSpeedKnots} kt, ${bestDwell.reversals} course reversals).`,
        source: asset.source || 'AIS Track Geometry Engine',
      });
    }
  }

  return anomalies.sort((a, b) => (b.dwellHours ?? 0) - (a.dwellHours ?? 0));
}

export function evaluateConstructionAnomalies(
  benchmarks: ChangeDetectionBenchmark[],
  observations: HistoricalObservation[],
  cursorMs: number
): GeotemporalAnomaly[] {
  const results: GeotemporalAnomaly[] = [];

  for (const ch of benchmarks) {
    const startYear = Number(ch.baselineYear) || 2016;
    const endYear = Number(ch.comparisonYear) || 2025;
    const startMs = Date.UTC(startYear, 0, 1);
    const endMs = Date.UTC(endYear, 11, 31);
    const clamped = Math.max(startMs, Math.min(endMs, cursorMs));
    const progressPct = Math.round(((clamped - startMs) / Math.max(1, endMs - startMs)) * 100);
    const severity: GeotemporalAnomaly['severity'] =
      ch.kind === 'coastal_reclamation' || ch.kind === 'urban_mega' ? 'High' : 'Elevated';

    results.push({
      id: `anom-const-${ch.id}`,
      kind: 'construction_change',
      title: `${ch.name} (${ch.baselineYear}→${ch.comparisonYear})`,
      subject: ch.country,
      severity,
      lat: ch.lat,
      lng: ch.lng,
      peakMs: Math.round((startMs + endMs) / 2),
      startMs,
      endMs,
      progressPct,
      summary: `${ch.observedChange}. Cursor progression: ${progressPct}% of documented buildout window.`,
      source: ch.source,
    });
  }

  for (const obs of observations) {
    const parsedStart = Date.parse(obs.baselineDate);
    const parsedEnd = Date.parse(obs.currentDate);
    const startMs = Number.isFinite(parsedStart) ? parsedStart : Date.UTC(2020, 0, 1);
    const endMs = Number.isFinite(parsedEnd) ? parsedEnd : Date.UTC(2026, 0, 1);
    const clamped = Math.max(startMs, Math.min(endMs, cursorMs));
    const progressPct = Math.round(((clamped - startMs) / Math.max(1, endMs - startMs)) * 100);
    results.push({
      id: `anom-obs-${obs.id}`,
      kind: 'construction_change',
      title: obs.title,
      subject: obs.locationLabel,
      severity: obs.changeSeverity === 'Major' ? 'High' : obs.changeSeverity === 'Moderate' ? 'Elevated' : 'Moderate',
      lat: obs.lat,
      lng: obs.lng,
      peakMs: endMs,
      startMs,
      endMs,
      progressPct,
      summary: `${obs.detectedChange} (${obs.baselineDate} → ${obs.currentDate}).`,
      source: 'Case Historical EO Log',
    });
  }

  return results;
}
