import type { MapPin } from '../types/intel';
import type { GeotemporalAnomaly } from './geotemporalOntology';
import { haversineDistanceKm, initialBearingDeg } from './geo';

export type OperationalDomain = 'all' | 'space' | 'air' | 'maritime' | 'land_edge';

export type SensorDomain = Exclude<OperationalDomain, 'all'>;

export type OpticMode = 'standard' | 'eo_obsidian' | 'nvg' | 'flir' | 'tactical_grid';

export type SensorModality = 'EO' | 'SAR' | 'AIS' | 'SIGINT' | 'FLIR' | 'SEISMIC';

export type TaskingPriority = 'Critical' | 'High' | 'Routine';

export type TaskingStatus =
  | 'pending_review'
  | 'approved'
  | 'dispatched'
  | 'collecting'
  | 'completed'
  | 'rejected'
  | 'overridden';

export interface DomainStackTier {
  id: SensorDomain;
  label: string;
  shortLabel: string;
  subtitle: string;
  altitudeBand: string;
  color: string;
  gisLayers: string[];
  assetCategories: Array<'FLT' | 'MIL' | 'SEA' | 'SUB' | 'SAT' | 'TRN' | 'REF'>;
}

export interface OpticModeSpec {
  id: OpticMode;
  label: string;
  shortLabel: string;
  description: string;
  filterClass: string;
  overlayClass: string;
  accentColor: string;
}

export interface MinimalAssetForTasking {
  id: string;
  callsign: string;
  type: string;
  lat: number;
  lng: number;
  speedKnots?: number;
  altitudeFeet?: number;
  altitudeMeters?: number;
  heading?: number;
  military?: boolean;
  source?: string;
}

export interface MinimalEarthquakeForTasking {
  id: string;
  title: string;
  mag: number;
  lat: number;
  lng: number;
  depthKm: number;
  timeUtc: string;
}

export interface SensorPlatform {
  id: string;
  name: string;
  domain: SensorDomain;
  modalities: SensorModality[];
  lat: number;
  lng: number;
  altitudeKm: number;
  cruiseSpeedKmh: number;
  footprintRadiusKm: number;
  liveTrack: boolean;
  source: string;
  availability: 'Ready' | 'Tasked' | 'Transit';
  orbitTrack?: Array<{ lat: number; lng: number }>;
}

export interface TaskingRule {
  id: string;
  name: string;
  description: string;
  triggerKind: 'loitering' | 'construction_change' | 'seismic' | 'strategic_pin' | 'mil_track';
  enabled: boolean;
  threshold: number;
  thresholdUnit: string;
  thresholdMin: number;
  thresholdMax: number;
  thresholdStep: number;
  preferredDomain: SensorDomain;
  preferredModality: SensorModality;
  defaultPriority: TaskingPriority;
  requiresHumanApproval: boolean;
}

export interface TaskingAuditEntry {
  atUtc: string;
  actor: string;
  action: string;
  note: string;
}

export interface SensorTaskOrder {
  id: string;
  dedupeKey: string;
  title: string;
  targetName: string;
  targetLat: number;
  targetLng: number;
  targetKind: 'anomaly' | 'earthquake' | 'pin' | 'track' | 'manual';
  ruleId: string | null;
  ruleName: string;
  platformId: string;
  platformName: string;
  domain: SensorDomain;
  modality: SensorModality;
  priority: TaskingPriority;
  status: TaskingStatus;
  confidencePct: number;
  distanceKm: number;
  bearingDeg: number;
  etaMinutes: number;
  footprintRadiusKm: number;
  rationale: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  audit: TaskingAuditEntry[];
}

export interface TaskingArcLink {
  orderId: string;
  title: string;
  status: TaskingStatus;
  priority: TaskingPriority;
  domain: SensorDomain;
  modality: SensorModality;
  fromLat: number;
  fromLng: number;
  fromName: string;
  toLat: number;
  toLng: number;
  toName: string;
  color: string;
  footprintRadiusKm: number;
  dashed: boolean;
}

export interface RangeRingSpec {
  radiusKm: number;
  label: string;
  strokeColor: string;
  opacity: number;
  dash: boolean;
}

export const DOMAIN_STACK_TIERS: DomainStackTier[] = [
  {
    id: 'space',
    label: 'Space & Orbital',
    shortLabel: 'Space',
    subtitle: 'LEO EO / SAR constellations & revisit cones',
    altitudeBand: '420–780 km',
    color: '#A855F7',
    gisLayers: ['sat_imagery', 'change_detect'],
    assetCategories: ['SAT'],
  },
  {
    id: 'air',
    label: 'Air & ISR',
    shortLabel: 'Air',
    subtitle: 'High-altitude recon, ADS-B & civil corridors',
    altitudeBand: 'FL180–FL600',
    color: '#38BDF8',
    gisLayers: ['airports_hubs', 'airline_routes'],
    assetCategories: ['FLT', 'MIL'],
  },
  {
    id: 'maritime',
    label: 'Maritime & Naval',
    shortLabel: 'Maritime',
    subtitle: 'AIS surface vessels, chokepoints & subsea links',
    altitudeBand: '0 m MSL',
    color: '#2DD4BF',
    gisLayers: ['seaports', 'chokepoints', 'subsea_cables'],
    assetCategories: ['SEA', 'SUB'],
  },
  {
    id: 'land_edge',
    label: 'Land & Tactical Edge',
    shortLabel: 'Land / Edge',
    subtitle: 'Rail, pipelines, seismic nodes & field pins',
    altitudeBand: 'Surface / AGL',
    color: '#F59E0B',
    gisLayers: ['rail_net', 'energy_infra', 'roads_net', 'earthquakes'],
    assetCategories: ['TRN', 'REF'],
  },
];

export const OPTIC_MODES: OpticModeSpec[] = [
  {
    id: 'standard',
    label: 'Standard',
    shortLabel: 'STD',
    description: 'Default cartographic contrast',
    filterClass: '',
    overlayClass: '',
    accentColor: '#94A3B8',
  },
  {
    id: 'eo_obsidian',
    label: 'EO Obsidian',
    shortLabel: 'EO',
    description: 'High-contrast dark monochrome electro-optical',
    filterClass: 'optic-eo-obsidian',
    overlayClass: 'optic-overlay-obsidian',
    accentColor: '#38BDF8',
  },
  {
    id: 'nvg',
    label: 'Night Vision',
    shortLabel: 'NVG',
    description: 'Green phosphor low-light intensification view',
    filterClass: 'optic-nvg',
    overlayClass: 'optic-overlay-nvg',
    accentColor: '#34D399',
  },
  {
    id: 'flir',
    label: 'Thermal IR',
    shortLabel: 'FLIR',
    description: 'Inverted high-contrast infrared signature view',
    filterClass: 'optic-flir',
    overlayClass: 'optic-overlay-flir',
    accentColor: '#F59E0B',
  },
  {
    id: 'tactical_grid',
    label: 'Tactical Grid',
    shortLabel: 'GRID',
    description: 'Low-luminance terrain with crisp graticule overlay',
    filterClass: 'optic-tactical-grid',
    overlayClass: 'optic-overlay-grid',
    accentColor: '#22D3EE',
  },
];

export const DEFAULT_TASKING_RULES: TaskingRule[] = [
  {
    id: 'rule-vessel-loiter',
    name: 'Vessel Loitering Dwell',
    description: 'Proposes LEO SAR + AIS sweep when surface vessel dwell meets threshold.',
    triggerKind: 'loitering',
    enabled: true,
    threshold: 12,
    thresholdUnit: 'h dwell',
    thresholdMin: 4,
    thresholdMax: 48,
    thresholdStep: 2,
    preferredDomain: 'space',
    preferredModality: 'SAR',
    defaultPriority: 'High',
    requiresHumanApproval: true,
  },
  {
    id: 'rule-eo-change',
    name: 'Construction Change Delta',
    description: 'Proposes optical EO revisit when site change score exceeds threshold.',
    triggerKind: 'construction_change',
    enabled: true,
    threshold: 55,
    thresholdUnit: '% change',
    thresholdMin: 25,
    thresholdMax: 95,
    thresholdStep: 5,
    preferredDomain: 'space',
    preferredModality: 'EO',
    defaultPriority: 'High',
    requiresHumanApproval: true,
  },
  {
    id: 'rule-seismic-watch',
    name: 'Seismic Infrastructure Cue',
    description: 'Proposes rapid radar/edge check after significant earthquakes.',
    triggerKind: 'seismic',
    enabled: true,
    threshold: 4.8,
    thresholdUnit: 'M',
    thresholdMin: 3.5,
    thresholdMax: 7.5,
    thresholdStep: 0.2,
    preferredDomain: 'land_edge',
    preferredModality: 'SEISMIC',
    defaultPriority: 'Critical',
    requiresHumanApproval: true,
  },
  {
    id: 'rule-chokepoint-pin',
    name: 'Strategic Facility Watch',
    description: 'Keeps maritime, energy, and facility case pins queued for routine verification.',
    triggerKind: 'strategic_pin',
    enabled: true,
    threshold: 1,
    thresholdUnit: 'pin',
    thresholdMin: 1,
    thresholdMax: 5,
    thresholdStep: 1,
    preferredDomain: 'air',
    preferredModality: 'FLIR',
    defaultPriority: 'Routine',
    requiresHumanApproval: true,
  },
  {
    id: 'rule-mil-crosscue',
    name: 'Airborne State Track Cue',
    description: 'Cross-cues RF/SIGINT observation on flagged state/military aircraft.',
    triggerKind: 'mil_track',
    enabled: false,
    threshold: 1,
    thresholdUnit: 'track',
    thresholdMin: 1,
    thresholdMax: 5,
    thresholdStep: 1,
    preferredDomain: 'air',
    preferredModality: 'SIGINT',
    defaultPriority: 'High',
    requiresHumanApproval: true,
  },
];

export const TASKING_STATUS_LABEL: Record<TaskingStatus, string> = {
  pending_review: 'Awaiting Approval',
  approved: 'Approved',
  dispatched: 'Dispatched',
  collecting: 'Collecting',
  completed: 'Completed',
  rejected: 'Rejected',
  overridden: 'Overridden',
};

export const TASKING_STATUS_COLOR: Record<TaskingStatus, string> = {
  pending_review: '#F59E0B',
  approved: '#38BDF8',
  dispatched: '#0EA5E9',
  collecting: '#2DD4BF',
  completed: '#10B981',
  rejected: '#64748B',
  overridden: '#A855F7',
};

const VALID_TRANSITIONS: Record<TaskingStatus, TaskingStatus[]> = {
  pending_review: ['approved', 'rejected', 'overridden'],
  approved: ['dispatched', 'rejected', 'overridden'],
  dispatched: ['collecting', 'completed', 'rejected', 'overridden'],
  collecting: ['completed', 'overridden'],
  overridden: ['approved', 'dispatched', 'rejected'],
  completed: [],
  rejected: ['pending_review'],
};

export function getAllowedTaskTransitions(status: TaskingStatus): TaskingStatus[] {
  return VALID_TRANSITIONS[status] ?? [];
}

export function buildAvailableSensorPlatforms(
  assets: MinimalAssetForTasking[] = [],
  limitLivePerDomain = 24
): SensorPlatform[] {
  const liveSat: SensorPlatform[] = [];
  const liveAir: SensorPlatform[] = [];
  const liveSea: SensorPlatform[] = [];

  for (const a of assets) {
    if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) continue;
    const t = a.type.toLowerCase();
    if (t.includes('sat') && liveSat.length < limitLivePerDomain) {
      const altKm = Number.isFinite(a.altitudeMeters)
        ? Math.max(0, (a.altitudeMeters as number) / 1000)
        : Number.isFinite(a.altitudeFeet)
        ? Math.max(0, (a.altitudeFeet as number) * 0.0003048)
        : 0;
      liveSat.push({
        id: `live-${a.id}`,
        name: a.callsign,
        domain: 'space',
        modalities: ['EO', 'SAR'],
        lat: a.lat,
        lng: a.lng,
        altitudeKm: Math.round(altKm),
        cruiseSpeedKmh: Math.max(0, Math.round((a.speedKnots ?? 0) * 1.852)),
        footprintRadiusKm: 170,
        liveTrack: true,
        source: a.source || 'Live Satellite Feed',
        availability: 'Ready',
      });
    } else if ((t.includes('air') || a.military) && liveAir.length < limitLivePerDomain) {
      const altKm = Number.isFinite(a.altitudeMeters)
        ? Math.max(0, (a.altitudeMeters as number) / 1000)
        : Number.isFinite(a.altitudeFeet)
        ? Math.max(0, (a.altitudeFeet as number) * 0.0003048)
        : 0;
      liveAir.push({
        id: `live-${a.id}`,
        name: a.callsign,
        domain: 'air',
        modalities: a.military ? ['FLIR', 'SIGINT', 'EO'] : ['EO', 'FLIR'],
        lat: a.lat,
        lng: a.lng,
        altitudeKm: Number(altKm.toFixed(1)),
        cruiseSpeedKmh: Math.max(0, Math.round((a.speedKnots ?? 0) * 1.852)),
        footprintRadiusKm: a.military ? 110 : 75,
        liveTrack: true,
        source: a.source || 'Live ADS-B Feed',
        availability: 'Ready',
      });
    } else if ((t.includes('vessel') || t.includes('sub')) && liveSea.length < limitLivePerDomain) {
      liveSea.push({
        id: `live-${a.id}`,
        name: a.callsign,
        domain: 'maritime',
        modalities: ['AIS', 'FLIR'],
        lat: a.lat,
        lng: a.lng,
        altitudeKm: 0,
        cruiseSpeedKmh: Math.max(0, Math.round((a.speedKnots ?? 0) * 1.852)),
        footprintRadiusKm: 65,
        liveTrack: true,
        source: a.source || 'Live AIS Feed',
        availability: 'Ready',
      });
    }
  }

  return [...liveSat, ...liveAir, ...liveSea];
}

export function selectBestPlatformForTarget(
  platforms: SensorPlatform[],
  targetLat: number,
  targetLng: number,
  preferredDomain: SensorDomain,
  preferredModality: SensorModality
): { platform: SensorPlatform; distanceKm: number; bearingDeg: number; etaMinutes: number } | null {
  const candidates = platforms.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
  );
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestScore = -Infinity;
  let bestDist = 0;
  let bestBearing = 0;

  for (const p of candidates) {
    const dist = haversineDistanceKm({ lat: p.lat, lng: p.lng }, { lat: targetLat, lng: targetLng });
    const brng = initialBearingDeg({ lat: p.lat, lng: p.lng }, { lat: targetLat, lng: targetLng });
    const domainBonus = p.domain === preferredDomain ? 420 : 0;
    const modalityBonus = p.modalities.includes(preferredModality) ? 380 : 0;
    const liveBonus = p.liveTrack ? 120 : 0;
    const distancePenalty = Math.min(900, dist * 0.14);
    const score = domainBonus + modalityBonus + liveBonus - distancePenalty;
    if (score > bestScore) {
      bestScore = score;
      best = p;
      bestDist = dist;
      bestBearing = brng;
    }
  }

  const etaMinutes = computeSensorEtaMinutes(best, bestDist);
  return {
    platform: best,
    distanceKm: bestDist,
    bearingDeg: bestBearing,
    etaMinutes,
  };
}

export function computeSensorEtaMinutes(platform: SensorPlatform, distanceKm: number): number {
  if (platform.domain === 'land_edge') {
    return Math.max(1, Math.min(20, Math.round(distanceKm / 850 + 1)));
  }
  if (platform.domain === 'space') {
    // LEO revisit estimate based on orbital ground distance
    return Math.max(3, Math.min(180, Math.round((distanceKm / 26000) * 60 + 4)));
  }
  const speed = Math.max(20, platform.cruiseSpeedKmh);
  return Math.max(2, Math.min(720, Math.round((distanceKm / speed) * 60)));
}

function nowIso(): string {
  return new Date().toISOString();
}

export interface EvaluateRulesContext {
  rules: TaskingRule[];
  platforms: SensorPlatform[];
  anomalies?: GeotemporalAnomaly[];
  earthquakes?: MinimalEarthquakeForTasking[];
  pins?: MapPin[];
  assets?: MinimalAssetForTasking[];
  existingOrders?: SensorTaskOrder[];
  maxNewOrders?: number;
}

export function evaluateTaskingRules(ctx: EvaluateRulesContext): SensorTaskOrder[] {
  const existingKeys = new Set((ctx.existingOrders ?? []).map((o) => o.dedupeKey));
  const proposals: SensorTaskOrder[] = [];
  const maxNew = ctx.maxNewOrders ?? 10;
  const ts = nowIso();

  const pushProposal = (
    dedupeKey: string,
    rule: TaskingRule,
    targetName: string,
    targetLat: number,
    targetLng: number,
    targetKind: SensorTaskOrder['targetKind'],
    title: string,
    priority: TaskingPriority,
    confidencePct: number,
    rationale: string
  ) => {
    if (proposals.length >= maxNew) return;
    if (existingKeys.has(dedupeKey)) return;
    if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) return;

    const match = selectBestPlatformForTarget(
      ctx.platforms,
      targetLat,
      targetLng,
      rule.preferredDomain,
      rule.preferredModality
    );
    if (!match) return;
    existingKeys.add(dedupeKey);
    proposals.push({
      id: `task-${dedupeKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}`,
      dedupeKey,
      title,
      targetName,
      targetLat: Number(targetLat.toFixed(4)),
      targetLng: Number(targetLng.toFixed(4)),
      targetKind,
      ruleId: rule.id,
      ruleName: rule.name,
      platformId: match.platform.id,
      platformName: match.platform.name,
      domain: match.platform.domain,
      modality: rule.preferredModality,
      priority,
      status: rule.requiresHumanApproval ? 'pending_review' : 'approved',
      confidencePct: Math.max(40, Math.min(99, Math.round(confidencePct))),
      distanceKm: match.distanceKm,
      bearingDeg: match.bearingDeg,
      etaMinutes: match.etaMinutes,
      footprintRadiusKm: match.platform.footprintRadiusKm,
      rationale,
      createdAtUtc: ts,
      updatedAtUtc: ts,
      audit: [
        {
          atUtc: ts,
          actor: 'Rule Engine',
          action: 'Proposed',
          note: `${rule.name} matched target (${match.platform.name}, ETA ${match.etaMinutes}m).`,
        },
      ],
    });
  };

  for (const rule of ctx.rules) {
    if (!rule.enabled) continue;

    if (rule.triggerKind === 'loitering') {
      for (const anom of ctx.anomalies ?? []) {
        if (anom.kind !== 'vessel_loitering') continue;
        const dwell = anom.dwellHours ?? 0;
        if (dwell < rule.threshold) continue;
        const cleanName = anom.title.replace(/^Vessel Loitering:\s*/i, '').trim() || anom.title;
        pushProposal(
          `loiter-${anom.id}`,
          rule,
          cleanName,
          anom.lat,
          anom.lng,
          'anomaly',
          `Verify loitering: ${cleanName}`,
          dwell >= 36 ? 'Critical' : rule.defaultPriority,
          anom.severity === 'High' ? 91 : 78,
          `Vessel dwell ${dwell.toFixed(0)}h >= rule threshold ${rule.threshold}h.`
        );
      }
    }

    if (rule.triggerKind === 'construction_change') {
      for (const anom of ctx.anomalies ?? []) {
        if (anom.kind !== 'construction_change') continue;
        const score = anom.progressPct ?? 0;
        if (score < rule.threshold) continue;
        pushProposal(
          `change-${anom.id}`,
          rule,
          anom.title,
          anom.lat,
          anom.lng,
          'anomaly',
          `EO revisit: ${anom.title}`,
          score >= 80 ? 'Critical' : rule.defaultPriority,
          Math.min(96, Math.round(60 + score * 0.35)),
          `Multi-year change progress ${score}% >= rule threshold ${rule.threshold}%.`
        );
      }
    }

    if (rule.triggerKind === 'seismic') {
      const quakes = [...(ctx.earthquakes ?? [])]
        .filter((q) => q.mag >= rule.threshold)
        .sort((a, b) => b.mag - a.mag)
        .slice(0, 3);
      for (const q of quakes) {
        pushProposal(
          `quake-${q.id}`,
          rule,
          q.title,
          q.lat,
          q.lng,
          'earthquake',
          `Assess M${q.mag.toFixed(1)} seismic site`,
          q.mag >= 6.0 ? 'Critical' : rule.defaultPriority,
          Math.min(95, Math.round(70 + q.mag * 3.5)),
          `Magnitude M${q.mag.toFixed(1)} >= threshold M${rule.threshold.toFixed(1)} (depth ${Math.round(q.depthKm)} km).`
        );
      }
    }

    if (rule.triggerKind === 'strategic_pin') {
      const strategic = (ctx.pins ?? [])
        .filter((p) =>
          ['Maritime', 'Energy', 'Facility', 'Infrastructure', 'Aviation'].includes(p.category)
        )
        .slice(0, 2);
      for (const pin of strategic) {
        pushProposal(
          `pin-${pin.id}`,
          rule,
          pin.title,
          pin.lat,
          pin.lng,
          'pin',
          `Persistent watch: ${pin.title}`,
          rule.defaultPriority,
          pin.confidence === 'Verified' ? 88 : 74,
          `Strategic ${pin.category} pin flagged for scheduled cross-domain verification.`
        );
      }
    }

    if (rule.triggerKind === 'mil_track') {
      const milAssets = (ctx.assets ?? []).filter((a) => a.military).slice(0, 2);
      for (const a of milAssets) {
        pushProposal(
          `mil-${a.id}`,
          rule,
          a.callsign,
          a.lat,
          a.lng,
          'track',
          `Cross-cue track: ${a.callsign}`,
          rule.defaultPriority,
          82,
          `Flagged state/military airborne track matched cross-cue rule.`
        );
      }
    }
  }

  return proposals;
}

export function createManualTaskOrder(params: {
  title: string;
  targetName: string;
  targetLat: number;
  targetLng: number;
  modality: SensorModality;
  priority: TaskingPriority;
  platform: SensorPlatform;
  note?: string;
  actor?: string;
}): SensorTaskOrder {
  const ts = nowIso();
  const dist = haversineDistanceKm(
    { lat: params.platform.lat, lng: params.platform.lng },
    { lat: params.targetLat, lng: params.targetLng }
  );
  const brng = initialBearingDeg(
    { lat: params.platform.lat, lng: params.platform.lng },
    { lat: params.targetLat, lng: params.targetLng }
  );
  const eta = computeSensorEtaMinutes(params.platform, dist);
  const id = `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    dedupeKey: id,
    title: params.title.trim() || `Manual ${params.modality} Collection`,
    targetName: params.targetName.trim() || `${params.targetLat.toFixed(2)}, ${params.targetLng.toFixed(2)}`,
    targetLat: Number(params.targetLat.toFixed(4)),
    targetLng: Number(params.targetLng.toFixed(4)),
    targetKind: 'manual',
    ruleId: null,
    ruleName: 'Manual Analyst Task',
    platformId: params.platform.id,
    platformName: params.platform.name,
    domain: params.platform.domain,
    modality: params.modality,
    priority: params.priority,
    status: 'approved',
    confidencePct: 95,
    distanceKm: dist,
    bearingDeg: brng,
    etaMinutes: eta,
    footprintRadiusKm: params.platform.footprintRadiusKm,
    rationale: params.note?.trim() || 'Direct analyst sensor tasking order.',
    createdAtUtc: ts,
    updatedAtUtc: ts,
    audit: [
      {
        atUtc: ts,
        actor: params.actor || 'Analyst',
        action: 'Created & Approved',
        note: params.note?.trim() || `Assigned ${params.platform.name} (${params.modality}).`,
      },
    ],
  };
}

export function transitionTaskStatus(
  order: SensorTaskOrder,
  nextStatus: TaskingStatus,
  actorLabel: string,
  note?: string,
  overridePlatform?: SensorPlatform
): SensorTaskOrder {
  const allowed = getAllowedTaskTransitions(order.status);
  if (!allowed.includes(nextStatus)) {
    return order;
  }
  const ts = nowIso();
  const nextPlatform = overridePlatform ?? null;
  const dist = nextPlatform
    ? haversineDistanceKm(
        { lat: nextPlatform.lat, lng: nextPlatform.lng },
        { lat: order.targetLat, lng: order.targetLng }
      )
    : order.distanceKm;
  const brng = nextPlatform
    ? initialBearingDeg(
        { lat: nextPlatform.lat, lng: nextPlatform.lng },
        { lat: order.targetLat, lng: order.targetLng }
      )
    : order.bearingDeg;
  const eta = nextPlatform ? computeSensorEtaMinutes(nextPlatform, dist) : order.etaMinutes;

  return {
    ...order,
    status: nextStatus,
    platformId: nextPlatform?.id ?? order.platformId,
    platformName: nextPlatform?.name ?? order.platformName,
    domain: nextPlatform?.domain ?? order.domain,
    footprintRadiusKm: nextPlatform?.footprintRadiusKm ?? order.footprintRadiusKm,
    distanceKm: dist,
    bearingDeg: brng,
    etaMinutes: eta,
    updatedAtUtc: ts,
    audit: [
      ...order.audit,
      {
        atUtc: ts,
        actor: actorLabel,
        action: TASKING_STATUS_LABEL[nextStatus],
        note:
          note?.trim() ||
          (nextPlatform
            ? `Reassigned to ${nextPlatform.name} (${nextPlatform.domain}).`
            : `Status changed to ${TASKING_STATUS_LABEL[nextStatus]}.`),
      },
    ],
  };
}

export function computeTaskingArcLinks(
  orders: SensorTaskOrder[],
  platforms: SensorPlatform[]
): TaskingArcLink[] {
  const platformById = new Map(platforms.map((p) => [p.id, p]));
  const arcs: TaskingArcLink[] = [];

  for (const order of orders) {
    if (order.status === 'rejected' || order.status === 'completed') continue;
    const plat = platformById.get(order.platformId);
    if (!plat) continue;

    arcs.push({
      orderId: order.id,
      title: order.title,
      status: order.status,
      priority: order.priority,
      domain: order.domain,
      modality: order.modality,
      fromLat: plat.lat,
      fromLng: plat.lng,
      fromName: plat.name,
      toLat: order.targetLat,
      toLng: order.targetLng,
      toName: order.targetName,
      color:
        order.priority === 'Critical' && order.status !== 'pending_review'
          ? '#EF4444'
          : TASKING_STATUS_COLOR[order.status],
      footprintRadiusKm: order.footprintRadiusKm,
      dashed: order.status === 'pending_review',
    });
  }

  return arcs;
}

export function buildConcentricRangeRings(
  radiiKm: number[] = [25, 50, 100, 250]
): RangeRingSpec[] {
  const palette = ['#22D3EE', '#38BDF8', '#0EA5E9', '#64748B'];
  return radiiKm.map((r, i) => ({
    radiusKm: r,
    label: `${r} km`,
    strokeColor: palette[i % palette.length],
    opacity: Math.max(0.28, 0.78 - i * 0.14),
    dash: i >= 2,
  }));
}

export function buildCirclePolygonCoords(
  lat: number,
  lng: number,
  radiusKm: number,
  segments = 48
): Array<{ lat: number; lng: number }> {
  const R = 6371.0088;
  const angDist = radiusKm / R;
  const lat1 = (lat * Math.PI) / 180;
  const lng1 = (lng * Math.PI) / 180;
  const coords: Array<{ lat: number; lng: number }> = [];

  for (let i = 0; i <= segments; i++) {
    const brng = (i / segments) * 2 * Math.PI;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angDist) +
        Math.cos(lat1) * Math.sin(angDist) * Math.cos(brng)
    );
    const lng2 =
      lng1 +
      Math.atan2(
        Math.sin(brng) * Math.sin(angDist) * Math.cos(lat1),
        Math.cos(angDist) - Math.sin(lat1) * Math.sin(lat2)
      );
    const normLng = ((((lng2 * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
    coords.push({ lat: (lat2 * 180) / Math.PI, lng: normLng });
  }
  return coords;
}

export function formatEtaLabel(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}m`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function getOpticSpec(mode: OpticMode): OpticModeSpec {
  return OPTIC_MODES.find((o) => o.id === mode) ?? OPTIC_MODES[0];
}

export interface TopocentricLookAngle {
  azDeg: number; // true azimuth from target to platform (0..360)
  elDeg: number; // clamped elevation above horizon (0..90)
  rawElDeg: number; // signed elevation angle (-90..90)
  slantRangeKm: number;
  groundRangeKm: number;
  aboveHorizon: boolean;
}

export function computeTopocentricLookAngle(
  targetLat: number,
  targetLng: number,
  platformLat: number,
  platformLng: number,
  platformAltKm: number
): TopocentricLookAngle {
  const R = 6371.0088;
  const h = Math.max(0, platformAltKm);
  const groundRangeKm = haversineDistanceKm(
    { lat: targetLat, lng: targetLng },
    { lat: platformLat, lng: platformLng }
  );
  const c = groundRangeKm / R;
  const rp = R + h;
  const sinC = Math.sin(c);
  const cosC = Math.cos(c);
  const slantRangeKm = Math.sqrt(Math.max(0, R * R + rp * rp - 2 * R * rp * cosC));
  const rawElDeg =
    groundRangeKm < 0.001
      ? h > 0
        ? 90
        : 0
      : (Math.atan2(rp * cosC - R, rp * sinC) * 180) / Math.PI;
  const elDeg = Math.max(0, Math.min(90, rawElDeg));
  const azDeg = initialBearingDeg(
    { lat: targetLat, lng: targetLng },
    { lat: platformLat, lng: platformLng }
  );

  return {
    azDeg: Number(azDeg.toFixed(2)),
    elDeg: Number(elDeg.toFixed(2)),
    rawElDeg: Number(rawElDeg.toFixed(2)),
    slantRangeKm: Number(slantRangeKm.toFixed(1)),
    groundRangeKm: Number(groundRangeKm.toFixed(1)),
    aboveHorizon: rawElDeg > 0,
  };
}

export interface SkyplotPoint {
  t: number; // 0..1 across real ephemeris track
  azDeg: number; // 0..360
  elDeg: number; // 0..90
  rawElDeg: number;
}

export interface SensorPassWindow {
  orderId: string;
  title: string;
  platformId: string;
  platformName: string;
  domain: SensorDomain;
  modality: SensorModality;
  color: string;
  hasEphemeris: boolean;
  aboveHorizon: boolean;
  currentAzDeg: number;
  currentElDeg: number;
  slantRangeKm: number;
  groundRangeKm: number;
  maxElevationDeg: number;
  sampledAtMs: number;
  skyplotArc: SkyplotPoint[];
}

export function computeSensorPassWindows(
  order: SensorTaskOrder,
  platform?: SensorPlatform | null,
  nowMs = Date.now()
): SensorPassWindow | null {
  if (
    !platform ||
    !Number.isFinite(platform.lat) ||
    !Number.isFinite(platform.lng) ||
    !Number.isFinite(order.targetLat) ||
    !Number.isFinite(order.targetLng)
  ) {
    return null;
  }

  const current = computeTopocentricLookAngle(
    order.targetLat,
    order.targetLng,
    platform.lat,
    platform.lng,
    platform.altitudeKm
  );

  const track = platform.orbitTrack;
  const skyplotArc: SkyplotPoint[] = [];
  let hasEphemeris = false;

  if (Array.isArray(track) && track.length >= 3) {
    const rawPts = track
      .filter((pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
      .map((pt) =>
        computeTopocentricLookAngle(
          order.targetLat,
          order.targetLng,
          pt.lat,
          pt.lng,
          platform.altitudeKm
        )
      );
    const visiblePts = rawPts.filter((p) => p.rawElDeg > 0);
    const chosen = visiblePts.length >= 2 ? visiblePts : rawPts;
    if (chosen.length >= 2) {
      hasEphemeris = true;
      for (let i = 0; i < chosen.length; i++) {
        skyplotArc.push({
          t: Number((i / (chosen.length - 1)).toFixed(4)),
          azDeg: chosen[i].azDeg,
          elDeg: chosen[i].elDeg,
          rawElDeg: chosen[i].rawElDeg,
        });
      }
    }
  }

  if (skyplotArc.length === 0) {
    skyplotArc.push({
      t: 0,
      azDeg: current.azDeg,
      elDeg: current.elDeg,
      rawElDeg: current.rawElDeg,
    });
  }

  const maxElevationDeg = Math.round(
    skyplotArc.reduce((mx, p) => Math.max(mx, p.elDeg), current.elDeg)
  );

  return {
    orderId: order.id,
    title: order.title,
    platformId: platform.id,
    platformName: platform.name,
    domain: order.domain,
    modality: order.modality,
    color:
      order.priority === 'Critical' && order.status !== 'pending_review'
        ? '#EF4444'
        : TASKING_STATUS_COLOR[order.status],
    hasEphemeris,
    aboveHorizon: current.aboveHorizon,
    currentAzDeg: current.azDeg,
    currentElDeg: current.elDeg,
    slantRangeKm: current.slantRangeKm,
    groundRangeKm: current.groundRangeKm,
    maxElevationDeg,
    sampledAtMs: nowMs,
    skyplotArc,
  };
}

export function computePassPointAtProgress(
  pass: SensorPassWindow,
  progress01: number
): { azDeg: number; elDeg: number; phase: 'LIVE' | 'BELOW' | 'TRACK' | 'TCA' } {
  const arc = pass.skyplotArc;
  if (!pass.hasEphemeris || arc.length < 2) {
    return {
      azDeg: pass.currentAzDeg,
      elDeg: pass.currentElDeg,
      phase: pass.aboveHorizon ? 'LIVE' : 'BELOW',
    };
  }
  const t = Math.max(0, Math.min(1, progress01));
  const scaled = t * (arc.length - 1);
  const idx0 = Math.floor(scaled);
  const idx1 = Math.min(arc.length - 1, idx0 + 1);
  const frac = scaled - idx0;
  const p0 = arc[idx0];
  const p1 = arc[idx1];

  let dAz = p1.azDeg - p0.azDeg;
  if (dAz > 180) dAz -= 360;
  if (dAz < -180) dAz += 360;
  const azDeg = (((p0.azDeg + dAz * frac) % 360) + 360) % 360;
  const elDeg = p0.elDeg + (p1.elDeg - p0.elDeg) * frac;

  const isNearPeak =
    pass.maxElevationDeg > 0 && Math.abs(elDeg - pass.maxElevationDeg) <= 2;

  return {
    azDeg,
    elDeg,
    phase: elDeg <= 0 ? 'BELOW' : isNearPeak ? 'TCA' : 'TRACK',
  };
}

export interface CoverageWebNode {
  id: string;
  label: string;
  lat: number;
  lng: number;
  outerRadiusKm: number;
  ringRadiiKm: number[];
  spokeCount: number;
  color: string;
  isLiveOrder: boolean;
}

export function buildCoverageWebSpecs(
  orders: SensorTaskOrder[] = [],
  aoiCenter: { lat: number; lng: number } | null = null
): CoverageWebNode[] {
  const nodes: CoverageWebNode[] = [];
  const usedCoords: Array<{ lat: number; lng: number }> = [];

  const tooClose = (lat: number, lng: number) =>
    usedCoords.some((c) => haversineDistanceKm(c, { lat, lng }) < 340);

  for (const order of orders) {
    if (nodes.length >= 4) break;
    if (order.status === 'rejected' || order.status === 'completed') continue;
    if (!Number.isFinite(order.targetLat) || !Number.isFinite(order.targetLng)) continue;
    if (tooClose(order.targetLat, order.targetLng)) continue;
    usedCoords.push({ lat: order.targetLat, lng: order.targetLng });
    const outer = order.domain === 'space' ? 860 : order.domain === 'air' ? 620 : 520;
    nodes.push({
      id: `web-${order.id}`,
      label: order.targetName,
      lat: order.targetLat,
      lng: order.targetLng,
      outerRadiusKm: outer,
      ringRadiiKm: [
        Math.round(outer * 0.25),
        Math.round(outer * 0.5),
        Math.round(outer * 0.75),
        outer,
      ],
      spokeCount: 12,
      color: '#EAB308',
      isLiveOrder: true,
    });
  }

  if (
    nodes.length === 0 &&
    aoiCenter &&
    Number.isFinite(aoiCenter.lat) &&
    Number.isFinite(aoiCenter.lng)
  ) {
    nodes.push({
      id: 'web-aoi',
      label: 'Active AOI Center',
      lat: aoiCenter.lat,
      lng: aoiCenter.lng,
      outerRadiusKm: 760,
      ringRadiiKm: [190, 380, 570, 760],
      spokeCount: 12,
      color: '#F59E0B',
      isLiveOrder: false,
    });
  }

  return nodes;
}

export function destinationPoint(
  latDeg: number,
  lngDeg: number,
  bearingDeg: number,
  distanceKm: number
): { lat: number; lng: number } {
  const R = 6371.0088;
  const ang = distanceKm / R;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (latDeg * Math.PI) / 180;
  const lng1 = (lngDeg * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(ang) + Math.cos(lat1) * Math.sin(ang) * Math.cos(brng)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(ang) * Math.cos(lat1),
      Math.cos(ang) - Math.sin(lat1) * Math.sin(lat2)
    );
  const normLng = ((((lng2 * 180) / Math.PI + 180) % 360) + 360) % 360 - 180;
  return {
    lat: Math.max(-89.5, Math.min(89.5, (lat2 * 180) / Math.PI)),
    lng: normLng,
  };
}

export function buildSectorBeamPolygonCoords(
  lat: number,
  lng: number,
  bearingDeg: number,
  halfAngleDeg: number,
  rangeKm: number,
  segments = 16
): Array<{ lat: number; lng: number }> {
  const steps = Math.max(4, segments);
  const half = Math.max(4, Math.min(65, halfAngleDeg));
  const out: Array<{ lat: number; lng: number }> = [{ lat, lng }];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const brng = bearingDeg - half + frac * half * 2;
    out.push(destinationPoint(lat, lng, brng, rangeKm));
  }
  out.push({ lat, lng });
  return out;
}

export function buildExclusionCrosshatchSegments(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  lineCount = 7
): Array<{ a: { lat: number; lng: number }; b: { lat: number; lng: number } }> {
  const count = Math.max(3, lineCount);
  const segs: Array<{ a: { lat: number; lng: number }; b: { lat: number; lng: number } }> = [];
  for (let i = 1; i <= count; i++) {
    const frac = (i / (count + 1)) * 2 - 1; // -1..1
    const yKm = frac * radiusKm * 0.92;
    const halfChord = Math.sqrt(Math.max(0, radiusKm * radiusKm - yKm * yKm));
    if (halfChord < 1) continue;
    // Diagonal 45° / 225° chords anchored off center
    const mid = destinationPoint(centerLat, centerLng, yKm >= 0 ? 315 : 135, Math.abs(yKm));
    const a = destinationPoint(mid.lat, mid.lng, 45, halfChord);
    const b = destinationPoint(mid.lat, mid.lng, 225, halfChord);
    segs.push({ a, b });
  }
  return segs;
}


