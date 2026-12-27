import type {
  CountryParameterKey,
  CountryProfile,
  EntityLink,
  EvidenceClass,
  IntelEntity,
  MapPin,
  ResearchItem,
  RiskDependencyItem,
  TimelineEvent,
} from '../types/intel';
import { COUNTRY_PARAMETERS } from '../types/intel';

export type FreshnessLabel = 'Fresh' | 'Aging' | 'Stale' | 'Undated';

export interface FreshnessAssessment {
  label: FreshnessLabel;
  ageDays: number | null;
  tone: 'emerald' | 'amber' | 'red' | 'slate';
}

export function assessSourceFreshness(
  dateStr: string | undefined,
  nowMs: number = Date.now()
): FreshnessAssessment {
  if (!dateStr || !dateStr.trim()) {
    return { label: 'Undated', ageDays: null, tone: 'slate' };
  }
  const normalized = dateStr
    .trim()
    .replace(/\s+UTC$/i, 'Z')
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\s+IST$/i, '$1T$2:00+05:30')
    .replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\s+IST$/i, '$1T$2+05:30')
    .replace(' ', 'T');
  const parsed = Date.parse(normalized);
  if (Number.isNaN(parsed)) {
    const isoMatch = dateStr.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (!isoMatch) return { label: 'Undated', ageDays: null, tone: 'slate' };
    const fallback = Date.parse(`${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T00:00:00Z`);
    if (Number.isNaN(fallback)) return { label: 'Undated', ageDays: null, tone: 'slate' };
    const days = Math.max(0, Math.floor((nowMs - fallback) / 86_400_000));
    return classifyAgeDays(days);
  }
  const days = Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));
  return classifyAgeDays(days);
}

function classifyAgeDays(days: number): FreshnessAssessment {
  if (days <= 30) return { label: 'Fresh', ageDays: days, tone: 'emerald' };
  if (days <= 90) return { label: 'Aging', ageDays: days, tone: 'amber' };
  return { label: 'Stale', ageDays: days, tone: 'red' };
}

const EVIDENCE_WEIGHT: Record<EvidenceClass, number> = {
  'Verified fact': 95,
  'Multiple-source corroboration': 82,
  'Analytical inference': 66,
  'Single-source reporting': 54,
  Hypothesis: 38,
  'Unverified claim': 24,
};

export function computeEvidenceReliabilityScore(
  evidenceClass: EvidenceClass,
  sourceCitation?: string,
  freshness?: FreshnessAssessment
): { score: number; band: 'High' | 'Moderate' | 'Low' } {
  let score = EVIDENCE_WEIGHT[evidenceClass] ?? 40;
  const trimmedSource = (sourceCitation ?? '').trim();
  if (trimmedSource.length >= 12) score += 4;
  else if (trimmedSource.length === 0) score -= 8;

  if (freshness) {
    if (freshness.label === 'Fresh') score += 3;
    else if (freshness.label === 'Stale') score -= 10;
    else if (freshness.label === 'Undated') score -= 5;
  }

  const clamped = Math.max(5, Math.min(100, Math.round(score)));
  const band = clamped >= 75 ? 'High' : clamped >= 50 ? 'Moderate' : 'Low';
  return { score: clamped, band };
}

export function formatProvenanceCitation(item: ResearchItem): string {
  const author = item.citationAuthor?.trim() || 'Desk Analyst';
  const yearPart = item.citationYear?.trim() || item.createdAt?.slice(0, 4) || 'n.d.';
  const projectPart = item.projectTag?.trim() || 'Meridian Desk';
  const urlPart = item.sourceUrl?.trim() ? ` ${item.sourceUrl.trim()}` : '';
  return `${author} (${yearPart}). "${item.title}." ${projectPart}. [${item.evidenceClass}]${urlPart}`;
}

export interface RiskAxis {
  axis: string;
  score: number; // 0 = resilient, 100 = high vulnerability
  detail: string;
}

export interface CountryRiskProfile {
  countryId: string;
  compositeScore: number;
  riskTier: 'Elevated' | 'Moderate' | 'Guarded';
  uncertaintyScore: number; // 0 = certain, 100 = highly uncertain
  uncertaintyDrivers: string[];
  evidenceReliabilityAvg: number;
  axes: RiskAxis[];
  freshnessCounts: Record<FreshnessLabel, number>;
}

const ELEVATED_TERMS = [
  'sanction',
  'conflict',
  'dispute',
  'chokepoint',
  'deficit',
  'volatile',
  'delay',
  'risk',
  'vulnerability',
  'dependent',
  'dependence',
  'shortage',
  'disruption',
  'bottleneck',
  'pressure',
  'tension',
];

const RESILIENCE_TERMS = [
  'surplus',
  'stable',
  'diversified',
  'verified',
  'resilient',
  'strong',
  'alliance',
  'growth',
  'agreement',
  'investment',
];

function scoreParamRisk(notes: string, evidenceClass: EvidenceClass, sources: string): number {
  const text = `${notes} ${sources}`.toLowerCase();
  let score = 46;
  for (const term of ELEVATED_TERMS) {
    if (text.includes(term)) score += 6;
  }
  for (const term of RESILIENCE_TERMS) {
    if (text.includes(term)) score -= 4;
  }
  if (evidenceClass === 'Unverified claim' || evidenceClass === 'Hypothesis') score += 8;
  if (!notes.trim()) score = 58;
  return Math.max(15, Math.min(95, Math.round(score)));
}

function axisScoreFromKeys(
  country: CountryProfile,
  keys: CountryParameterKey[],
  label: string,
  extraRiskBoost = 0
): RiskAxis {
  const vals = keys.map((k) => {
    const p = country.parameters[k];
    return scoreParamRisk(p.notes, p.evidenceClass, p.sources);
  });
  const avg = Math.round(vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length));
  const score = Math.max(12, Math.min(96, avg + extraRiskBoost));
  const weakKeys = keys.filter(
    (k) =>
      country.parameters[k].evidenceClass === 'Unverified claim' ||
      country.parameters[k].evidenceClass === 'Hypothesis' ||
      !country.parameters[k].notes.trim()
  );
  const detail =
    weakKeys.length > 0
      ? `${weakKeys.length} parameter(s) require stronger verification`
      : 'Backed by recorded dossier parameters';
  return { axis: label, score, detail };
}

export function computeCountryRiskProfile(
  country: CountryProfile,
  timelineEvents: TimelineEvent[] = [],
  riskDependencies: RiskDependencyItem[] = [],
  nowMs: number = Date.now()
): CountryRiskProfile {
  const countryEvents = timelineEvents.filter((e) => e.countryId === country.id);
  const securityEventCount = countryEvents.filter((e) => e.category === 'Security').length;
  const countryDeps = riskDependencies.filter((d) => d.countryId === country.id);
  const depBoost = countryDeps.reduce(
    (acc, d) => acc + (d.exposure === 'High' ? 6 : d.exposure === 'Moderate' ? 3 : 1),
    0
  );

  const axes: RiskAxis[] = [
    axisScoreFromKeys(country, ['politics', 'society'], 'Political & Governance', securityEventCount * 3),
    axisScoreFromKeys(country, ['economy', 'demographics'], 'Economic & Fiscal'),
    axisScoreFromKeys(country, ['energy', 'foodWater'], 'Energy & Resources', Math.min(8, Math.round(depBoost / 2))),
    axisScoreFromKeys(country, ['trade', 'strategic'], 'Trade & Maritime', Math.min(10, depBoost)),
    axisScoreFromKeys(country, ['transportation', 'technology'], 'Infrastructure & Tech'),
    axisScoreFromKeys(country, ['foreignRelations', 'military', 'environment'], 'Strategic & External', securityEventCount * 2),
  ];

  const compositeScore = Math.round(axes.reduce((a, b) => a + b.score, 0) / axes.length);
  const riskTier = compositeScore >= 64 ? 'Elevated' : compositeScore >= 46 ? 'Moderate' : 'Guarded';

  const freshnessCounts: Record<FreshnessLabel, number> = {
    Fresh: 0,
    Aging: 0,
    Stale: 0,
    Undated: 0,
  };
  let reliabilityTotal = 0;
  let unverifiedCount = 0;
  let uncitedCount = 0;

  for (const meta of COUNTRY_PARAMETERS) {
    const entry = country.parameters[meta.key];
    const freshness = assessSourceFreshness(country.updatedAt, nowMs);
    freshnessCounts[freshness.label] += 1;
    reliabilityTotal += computeEvidenceReliabilityScore(
      entry.evidenceClass,
      entry.sources,
      freshness
    ).score;
    if (
      entry.evidenceClass === 'Unverified claim' ||
      entry.evidenceClass === 'Hypothesis' ||
      entry.evidenceClass === 'Single-source reporting'
    ) {
      unverifiedCount += 1;
    }
    if (!entry.sources.trim()) uncitedCount += 1;
  }

  const evidenceReliabilityAvg = Math.round(reliabilityTotal / COUNTRY_PARAMETERS.length);
  const uncertaintyScore = Math.max(
    10,
    Math.min(
      95,
      Math.round(
        100 -
          evidenceReliabilityAvg +
          (country.confidenceRating === 'Low' ? 14 : country.confidenceRating === 'Moderate' ? 5 : -6)
      )
    )
  );

  const uncertaintyDrivers: string[] = [];
  if (unverifiedCount > 0) {
    uncertaintyDrivers.push(`${unverifiedCount} of 15 parameters rely on single-source, assumed, or pending evidence.`);
  }
  if (uncitedCount > 0) {
    uncertaintyDrivers.push(`${uncitedCount} parameter(s) lack explicit source citations.`);
  }
  if (freshnessCounts.Stale > 0 || freshnessCounts.Undated > 0) {
    uncertaintyDrivers.push(
      `${freshnessCounts.Stale + freshnessCounts.Undated} parameter(s) are stale (>90 days) or undated.`
    );
  }
  if (country.indicators.length < 3) {
    uncertaintyDrivers.push('Fewer than 3 quantitative indicators recorded for cross-validation.');
  }
  if (uncertaintyDrivers.length === 0) {
    uncertaintyDrivers.push('Evidence coverage is balanced across cited, corroborated parameters.');
  }

  return {
    countryId: country.id,
    compositeScore,
    riskTier,
    uncertaintyScore,
    uncertaintyDrivers,
    evidenceReliabilityAvg,
    axes,
    freshnessCounts,
  };
}

export interface ContradictionFinding {
  id: string;
  itemAId: string;
  itemATitle: string;
  itemBId: string;
  itemBTitle: string;
  countryId?: string;
  severity: 'High' | 'Moderate';
  reason: string;
  sharedTerms: string[];
}

const OPPOSITION_PAIRS: Array<[string[], string[], string]> = [
  [['increase', 'increasing', 'rising', 'surge', 'expand', 'expanding', 'growth'], ['decrease', 'decreasing', 'falling', 'decline', 'contract', 'contracting', 'drop'], 'directional trend'],
  [['surplus', 'excess', 'abundant'], ['shortage', 'deficit', 'scarce', 'constrained'], 'supply balance'],
  [['stable', 'stabilizing', 'resilient', 'calm'], ['unstable', 'volatile', 'disrupted', 'fragile', 'crisis'], 'stability outlook'],
  [['confirmed', 'verified', 'corroborated'], ['unverified', 'denied', 'disputed', 'unconfirmed', 'rumored'], 'verification status'],
  [['accelerate', 'on schedule', 'completed', 'operational'], ['delay', 'delayed', 'halted', 'suspended', 'stalled'], 'timeline status'],
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after', 'under',
  'about', 'their', 'which', 'would', 'could', 'there', 'have', 'been', 'were', 'will',
  'more', 'less', 'also', 'than', 'note', 'report', 'country', 'source', 'evidence',
]);

function extractTopicTokens(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  return new Set(tokens);
}

export function detectContradictions(items: ResearchItem[]): ContradictionFinding[] {
  const findings: ContradictionFinding[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      const sameCountry = a.countryId && b.countryId && a.countryId === b.countryId;
      const textA = `${a.title} ${a.facts} ${a.assumptions}`.toLowerCase();
      const textB = `${b.title} ${b.facts} ${b.assumptions}`.toLowerCase();
      const tokensA = extractTopicTokens(`${a.title} ${a.tags.join(' ')} ${a.projectTag}`);
      const tokensB = extractTopicTokens(`${b.title} ${b.tags.join(' ')} ${b.projectTag}`);
      const sharedTerms = [...tokensA].filter((t) => tokensB.has(t)).slice(0, 5);

      if (!sameCountry && sharedTerms.length < 2) continue;

      for (const [groupPos, groupNeg, label] of OPPOSITION_PAIRS) {
        const aPos = groupPos.find((w) => textA.includes(w));
        const aNeg = groupNeg.find((w) => textA.includes(w));
        const bPos = groupPos.find((w) => textB.includes(w));
        const bNeg = groupNeg.find((w) => textB.includes(w));

        const conflictTermA = aPos && bNeg ? aPos : aNeg && bPos ? aNeg : null;
        const conflictTermB = aPos && bNeg ? bNeg : aNeg && bPos ? bPos : null;

        if (conflictTermA && conflictTermB) {
          findings.push({
            id: `contra-${a.id}-${b.id}-${label.replace(/\s+/g, '-')}`,
            itemAId: a.id,
            itemATitle: a.title,
            itemBId: b.id,
            itemBTitle: b.title,
            countryId: sameCountry ? a.countryId : undefined,
            severity: sameCountry && sharedTerms.length >= 1 ? 'High' : 'Moderate',
            reason: `Conflicting ${label}: "${conflictTermA}" vs. "${conflictTermB}"`,
            sharedTerms,
          });
          break;
        }
      }
    }
  }
  return findings.sort((x, y) => (x.severity === 'High' && y.severity !== 'High' ? -1 : 1));
}

export interface NetworkMetrics {
  nodeCount: number;
  edgeCount: number;
  densityPct: number;
  isolatedCount: number;
  topHubs: Array<{ id: string; name: string; type: string; degree: number; centralityPct: number }>;
}

export function computeNetworkCentrality(
  entities: IntelEntity[],
  links: EntityLink[]
): NetworkMetrics {
  const degree = new Map<string, number>();
  for (const e of entities) degree.set(e.id, 0);
  for (const l of links) {
    if (degree.has(l.fromId) && degree.has(l.toId)) {
      degree.set(l.fromId, (degree.get(l.fromId) ?? 0) + 1);
      degree.set(l.toId, (degree.get(l.toId) ?? 0) + 1);
    }
  }
  const n = entities.length;
  const maxEdges = n > 1 ? (n * (n - 1)) / 2 : 1;
  const validEdgeCount = links.filter((l) => degree.has(l.fromId) && degree.has(l.toId)).length;
  const densityPct = n > 1 ? Math.min(100, Math.round((validEdgeCount / maxEdges) * 100)) : 0;
  const isolatedCount = [...degree.values()].filter((d) => d === 0).length;
  const denom = Math.max(1, n - 1);

  const topHubs = entities
    .map((e) => {
      const deg = degree.get(e.id) ?? 0;
      return {
        id: e.id,
        name: e.name,
        type: e.type,
        degree: deg,
        centralityPct: Math.round((deg / denom) * 100),
      };
    })
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 5);

  return {
    nodeCount: n,
    edgeCount: validEdgeCount,
    densityPct,
    isolatedCount,
    topHubs,
  };
}

export interface MaritimeInfraSummary {
  maritimeCount: number;
  infrastructureCount: number;
  energyCount: number;
  aviationCount: number;
  totalTrackedSites: number;
  strategicChokepointPins: MapPin[];
}

export function buildMaritimeAndInfraSummary(pins: MapPin[]): MaritimeInfraSummary {
  const maritimePins = pins.filter((p) => p.category === 'Maritime');
  const infraPins = pins.filter((p) => p.category === 'Infrastructure');
  const energyPins = pins.filter((p) => p.category === 'Energy');
  const aviationPins = pins.filter((p) => p.category === 'Aviation');
  const relevant = [...maritimePins, ...infraPins, ...energyPins];
  return {
    maritimeCount: maritimePins.length,
    infrastructureCount: infraPins.length,
    energyCount: energyPins.length,
    aviationCount: aviationPins.length,
    totalTrackedSites: relevant.length,
    strategicChokepointPins: relevant.slice(0, 8),
  };
}
