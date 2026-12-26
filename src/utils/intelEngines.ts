import type {
  CountryProfile,
  EntityLink,
  IndicatorAlert,
  IntelEntity,
  MapPin,
  ResearchItem,
  RiskDependencyItem,
  TimelineEvent,
  WarningCategory,
} from '../types/intel';
import { computeCountryRiskProfile } from './analytics';

export interface DependencyAssessment {
  economicDependency: { score: number; band: 'High' | 'Moderate' | 'Low'; drivers: string[] };
  infrastructureDependency: { score: number; band: 'High' | 'Moderate' | 'Low'; drivers: string[] };
  tradePartners: Array<{ partner: string; relationship: string; sector: string; evidence: string }>;
  strategicChokepoints: Array<{ name: string; exposure: 'High' | 'Moderate' | 'Low'; note: string }>;
  regionalInfluence: { score: number; tier: 'Major' | 'Regional' | 'Emerging' | 'Niche'; summary: string };
  historicalTrends: Array<{ date: string; category: string; title: string; trajectory: 'Escalating' | 'Constructive' | 'Neutral' }>;
  forecastsWithRanges: Array<{
    domain: string;
    horizon: string;
    lowBound: number;
    baseCase: number;
    highBound: number;
    unit: string;
    confidence: 'High' | 'Moderate' | 'Low';
    rationale: string;
  }>;
}

function bandFromScore(score: number): 'High' | 'Moderate' | 'Low' {
  if (score >= 65) return 'High';
  if (score >= 42) return 'Moderate';
  return 'Low';
}

function extractMentionedCountries(
  target: CountryProfile,
  allCountries: CountryProfile[]
): Array<{ partner: string; relationship: string; sector: string; evidence: string }> {
  const haystack = `${target.overview} ${target.parameters.trade.notes} ${target.parameters.foreignRelations.notes} ${target.parameters.energy.notes} ${target.parameters.strategic.notes}`.toLowerCase();
  const partners: Array<{ partner: string; relationship: string; sector: string; evidence: string }> = [];

  for (const other of allCountries) {
    if (other.id === target.id) continue;
    if (haystack.includes(other.name.toLowerCase())) {
      const sector = haystack.includes('energy') || haystack.includes('hydro') || haystack.includes('power')
        ? 'Energy & Grid'
        : haystack.includes('port') || haystack.includes('maritime') || haystack.includes('shipping')
        ? 'Maritime & Freight'
        : 'Trade & Diplomacy';
      partners.push({
        partner: `${other.name} (${other.isoCode})`,
        relationship: 'Cross-referenced dossier linkage',
        sector,
        evidence: target.parameters.trade.evidenceClass,
      });
    }
  }

  // Detect well-known bilateral partners referenced inside text notes
  const commonPartners: Array<[string, string, string]> = [
    ['india', 'Bilateral trade / energy partner', 'Energy & Commerce'],
    ['china', 'Trade / infrastructure partner', 'Supply Chains'],
    ['united states', 'Strategic / trade partner', 'Finance & Security'],
    ['european union', 'Regulatory / trade bloc', 'Trade & Standards'],
    ['japan', 'Development / tech partner', 'Infrastructure & Tech'],
    ['singapore', 'Transit / financial hub', 'Maritime & Finance'],
    ['germany', 'Industrial / trade corridor', 'Manufacturing & Ports'],
    ['asean', 'Regional trade framework', 'Regional Trade'],
  ];

  for (const [kw, relationship, sector] of commonPartners) {
    if (target.name.toLowerCase().includes(kw)) continue;
    if (haystack.includes(kw) && !partners.some((p) => p.partner.toLowerCase().includes(kw))) {
      partners.push({
        partner: kw.replace(/\b\w/g, (m) => m.toUpperCase()),
        relationship,
        sector,
        evidence: target.parameters.trade.evidenceClass,
      });
    }
  }

  if (partners.length === 0) {
    partners.push({
      partner: 'Regional partners (add notes to Trade & Foreign Relations)',
      relationship: 'Pending source mapping',
      sector: 'General Trade',
      evidence: 'Unverified claim',
    });
  }

  return partners.slice(0, 6);
}

const CHOKEPOINT_KEYWORDS: Array<{ term: string; label: string; note: string }> = [
  { term: 'malacca', label: 'Strait of Malacca', note: 'Major Indo-Pacific container & energy transit corridor.' },
  { term: 'hormuz', label: 'Strait of Hormuz', note: 'Global seaborne crude and LNG transit bottleneck.' },
  { term: 'suez', label: 'Suez Canal / Red Sea', note: 'Europe–Asia maritime route sensitive to diversion shocks.' },
  { term: 'bab al-mandab', label: 'Bab al-Mandab', note: 'Southern Red Sea chokepoint affecting insurance and routing.' },
  { term: 'panama', label: 'Panama Canal', note: 'Drought-sensitive interoceanic shipping lock system.' },
  { term: 'siliguri', label: 'Siliguri Corridor', note: 'Narrow overland logistics corridor linking Himalayan states.' },
  { term: 'rotterdam', label: 'Maasvlakte / Rhine Delta', note: 'Primary North Sea–Rhine inland barge & energy gateway.' },
  { term: 'port', label: 'Primary Seaport Gateway', note: 'Single-port congestion or berth outage risk.' },
  { term: 'mountain', label: 'Highland Pass / Overland Route', note: 'Weather- and landslide-exposed road/freight access.' },
  { term: 'island', label: 'Oceanic Sea-Lane Dependence', note: 'Maritime fuel, food, and submarine cable exposure.' },
  { term: 'strait', label: 'Regional Maritime Strait', note: 'Narrow sea lane requiring routing redundancy.' },
  { term: 'grid', label: 'Cross-Border Power Interconnector', note: 'Transmission bottleneck affecting peak seasonal exports/imports.' },
];

export function computeAdvancedCountryAssessment(
  country: CountryProfile,
  allCountries: CountryProfile[],
  timelineEvents: TimelineEvent[],
  riskDependencies: RiskDependencyItem[],
  alerts: IndicatorAlert[],
  pins: MapPin[]
): DependencyAssessment {
  const baseRisk = computeCountryRiskProfile(country, timelineEvents, riskDependencies);
  const fullText = Object.values(country.parameters)
    .map((p) => p.notes)
    .join(' ')
    .toLowerCase();

  const econTerms = ['import', 'dependent', 'dependence', 'single', 'tourism', 'remittance', 'debt', 'currency', 'export', 'concentration', 'deficit'];
  const infraTerms = ['grid', 'port', 'highway', 'cable', 'rail', 'pipeline', 'airport', 'transmission', 'hydro', 'dam', 'storage', 'corridor', 'bottleneck'];

  const econHits = econTerms.filter((t) => fullText.includes(t)).length;
  const infraHits = infraTerms.filter((t) => fullText.includes(t)).length;
  const countryDeps = riskDependencies.filter((r) => r.countryId === country.id);
  const highDeps = countryDeps.filter((r) => r.exposure === 'High').length;

  const econScore = Math.max(18, Math.min(95, Math.round(35 + econHits * 7 + highDeps * 6)));
  const infraScore = Math.max(18, Math.min(95, Math.round(32 + infraHits * 6 + highDeps * 5)));

  const econDrivers: string[] = [];
  if (fullText.includes('import') || fullText.includes('dependent')) econDrivers.push('External import or revenue concentration noted in dossier.');
  if (fullText.includes('tourism')) econDrivers.push('Sensitivity to international travel & service demand cycles.');
  if (fullText.includes('hydro') || fullText.includes('export')) econDrivers.push('Export revenue concentration in core commodity/energy sectors.');
  if (highDeps > 0) econDrivers.push(`${highDeps} High-exposure dependency record(s) linked in Risk Matrix.`);
  if (econDrivers.length === 0) econDrivers.push('Baseline economic structure derived from documented indicators.');

  const infraDrivers: string[] = [];
  if (fullText.includes('port') || fullText.includes('shipping')) infraDrivers.push('Reliance on maritime port throughput and terminal uptime.');
  if (fullText.includes('grid') || fullText.includes('hydro') || fullText.includes('power')) infraDrivers.push('Transmission/generation capacity shapes seasonal reliability.');
  if (fullText.includes('cable') || fullText.includes('fiber')) infraDrivers.push('Submarine data cable and digital corridor redundancy.');
  if (fullText.includes('mountain') || fullText.includes('road')) infraDrivers.push('Terrain-constrained overland freight links.');
  if (infraDrivers.length === 0) infraDrivers.push('Expand Transportation & Energy notes for deeper dependency mapping.');

  const strategicChokepoints = CHOKEPOINT_KEYWORDS.filter((k) => fullText.includes(k.term))
    .slice(0, 5)
    .map((k) => ({
      name: k.label,
      exposure: (k.term === 'malacca' || k.term === 'hormuz' || k.term === 'suez' || highDeps >= 2 ? 'High' : 'Moderate') as 'High' | 'Moderate' | 'Low',
      note: k.note,
    }));

  const nearbyPins = pins.filter((p) => Math.abs(p.lat - country.lat) < 6 && Math.abs(p.lng - country.lng) < 6);
  if (strategicChokepoints.length === 0) {
    strategicChokepoints.push({
      name: nearbyPins[0]?.title || `${country.region} primary corridor`,
      exposure: 'Low',
      note: nearbyPins.length > 0
        ? `Cross-referenced from ${nearbyPins.length} nearby GEOINT site pin(s).`
        : 'No acute chokepoint flagged yet in current dossier text.',
    });
  }

  const influenceKeywords = ['hub', 'gateway', 'financial', 'transit', 'leader', 'major', 'strategic', 'global', 'center', 'centre', 'corridor', 'alliance', 'regional'];
  const infHits = influenceKeywords.filter((t) => fullText.includes(t)).length;
  const infScore = Math.max(22, Math.min(96, Math.round(30 + infHits * 8 + country.indicators.length * 3)));
  const infTier = infScore >= 76 ? 'Major' : infScore >= 58 ? 'Regional' : infScore >= 40 ? 'Emerging' : 'Niche';

  const events = timelineEvents
    .filter((e) => e.countryId === country.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  const historicalTrends = events.slice(-8).map((ev) => {
    const t = `${ev.title} ${ev.description}`.toLowerCase();
    const trajectory: 'Escalating' | 'Constructive' | 'Neutral' =
      t.includes('delay') || t.includes('dispute') || t.includes('tension') || t.includes('shortage') || t.includes('risk')
        ? 'Escalating'
        : t.includes('expand') || t.includes('agreement') || t.includes('launch') || t.includes('growth') || t.includes('upgrade')
        ? 'Constructive'
        : 'Neutral';
    return { date: ev.date, category: ev.category, title: ev.title, trajectory };
  });

  const activeAlertBoost = alerts.filter((a) => a.countryId === country.id && a.status !== 'Resolved').length * 4;
  const uncBand = Math.max(6, Math.min(22, Math.round(baseRisk.uncertaintyScore / 4)));
  const riskBase = Math.max(15, Math.min(92, baseRisk.compositeScore + activeAlertBoost));
  const confLabel = country.confidenceRating;

  const forecastsWithRanges: DependencyAssessment['forecastsWithRanges'] = [
    {
      domain: 'Composite Risk Trajectory',
      horizon: '6–12 Months',
      lowBound: Math.max(5, riskBase - uncBand),
      baseCase: riskBase,
      highBound: Math.min(98, riskBase + uncBand),
      unit: '/100',
      confidence: confLabel,
      rationale: 'Derived from 6-axis vulnerability baseline, open early warnings, and dossier evidence uncertainty.',
    },
    {
      domain: 'Economic & Trade Exposure',
      horizon: '12 Months',
      lowBound: Math.max(5, econScore - uncBand),
      baseCase: econScore,
      highBound: Math.min(98, econScore + uncBand),
      unit: '/100',
      confidence: confLabel === 'High' ? 'Moderate' : confLabel,
      rationale: 'Uncertainty range reflects reliance on partner concentration and external demand indicators.',
    },
    {
      domain: 'Infrastructure Resilience Pressure',
      horizon: '12–24 Months',
      lowBound: Math.max(5, infraScore - Math.round(uncBand * 0.9)),
      baseCase: infraScore,
      highBound: Math.min(98, infraScore + Math.round(uncBand * 0.9)),
      unit: '/100',
      confidence: 'Moderate',
      rationale: 'Reflects grid, port, transport, and digital corridor stress mentions across parameters.',
    },
  ];

  return {
    economicDependency: { score: econScore, band: bandFromScore(econScore), drivers: econDrivers },
    infrastructureDependency: { score: infraScore, band: bandFromScore(infraScore), drivers: infraDrivers },
    tradePartners: extractMentionedCountries(country, allCountries),
    strategicChokepoints,
    regionalInfluence: {
      score: infScore,
      tier: infTier,
      summary: `${country.name} exhibits ${infTier.toLowerCase()}-level regional leverage anchored in ${country.region}, supported by ${country.indicators.length} quantitative indicator(s) and ${nearbyPins.length} mapped strategic site(s).`,
    },
    historicalTrends,
    forecastsWithRanges,
  };
}

export interface SemanticSearchHit {
  itemId: string;
  title: string;
  evidenceClass: string;
  citationAuthor: string;
  citationYear: string;
  sourceUrl: string;
  score: number;
  passage: string;
  matchedTerms: string[];
}

const SEARCH_STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'find', 'every',
  'document', 'library', 'discussing', 'about', 'what', 'which', 'where', 'when', 'have',
  'been', 'were', 'will', 'your', 'our', 'all', 'are', 'not', 'but', 'can', 'how',
]);

export function tokenizeSearchQuery(query: string): string[] {
  return [...new Set(
    query
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !SEARCH_STOP.has(t))
  )];
}

export function semanticPassageSearch(
  query: string,
  items: ResearchItem[],
  maxResults = 10
): SemanticSearchHit[] {
  const terms = tokenizeSearchQuery(query);
  if (terms.length === 0) return [];

  const hits: SemanticSearchHit[] = [];

  for (const item of items) {
    const fullText = [
      item.title,
      item.projectTag,
      item.facts,
      item.assumptions,
      item.competingExplanations.join(' '),
      item.unansweredQuestion,
      item.tags.join(' '),
      item.rawExcerpt || '',
    ].join('. ');

    const lowerFull = fullText.toLowerCase();
    const matchedTerms = terms.filter((t) => lowerFull.includes(t));
    if (matchedTerms.length === 0) continue;

    // Pick best matching sentence/passage
    const sentences = fullText
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 16);

    let bestSentence = item.facts.slice(0, 260);
    let bestSentMatches = -1;
    for (const s of sentences) {
      const ls = s.toLowerCase();
      const count = terms.filter((t) => ls.includes(t)).length;
      if (count > bestSentMatches) {
        bestSentMatches = count;
        bestSentence = s.slice(0, 320);
      }
    }

    const titleBonus = terms.filter((t) => item.title.toLowerCase().includes(t)).length * 14;
    const tagBonus = terms.filter((t) => item.tags.some((tg) => tg.toLowerCase().includes(t))).length * 8;
    const coverage = (matchedTerms.length / terms.length) * 65;
    const passageBonus = Math.min(20, Math.max(0, bestSentMatches) * 7);
    const score = Math.min(99, Math.round(coverage + titleBonus + tagBonus + passageBonus));

    hits.push({
      itemId: item.id,
      title: item.title,
      evidenceClass: item.evidenceClass,
      citationAuthor: item.citationAuthor,
      citationYear: item.citationYear,
      sourceUrl: item.sourceUrl,
      score,
      passage: bestSentence,
      matchedTerms,
    });
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, maxResults);
}

export function parseCsvTable(rawText: string, maxRows = 30): { headers: string[]; rows: string[][] } | null {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const delim = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).slice(0, 12);
  if (headers.length < 2) return null;
  const rows = lines.slice(1, maxRows + 1).map((l) => splitLine(l).slice(0, headers.length));
  return { headers, rows };
}

export function inferWarningCategory(indicator: string, title: string): WarningCategory {
  const t = `${indicator} ${title}`.toLowerCase();
  if (/\b(policy|law|regulation|ban|decree|tariff ban)\b/.test(t)) {
    return 'Government policy change';
  }
  if (/\b(energy|hydro|hydropower|oil|gas|power|fuel|grid)\b/.test(t)) {
    return 'Energy disruption';
  }
  if (/\b(maritime|port|ports|vessel|vessels|shipping|canal|strait|berth)\b/.test(t)) {
    return 'Maritime disruption';
  }
  if (/\b(trade|tariff|export|exports|import|imports|freight)\b/.test(t)) {
    return 'Trade flow shift';
  }
  if (/\b(disaster|quake|earthquake|flood|storm|cyclone|drought)\b/.test(t)) {
    return 'Natural disaster';
  }
  if (/\b(diplomat|diplomatic|embassy|border|summit|tension|sanction|sanctions)\b/.test(t)) {
    return 'Diplomatic tension';
  }
  if (/\b(election|elections|cabinet|protest|parliament|coalition|political)\b/.test(t)) {
    return 'Political development';
  }
  return 'Economic deterioration';
}

export function findShortestEntityPath(
  fromId: string,
  toId: string,
  entities: IntelEntity[],
  links: EntityLink[]
): string[] {
  if (!fromId || !toId || fromId === toId) return fromId ? [fromId] : [];
  const adj = new Map<string, string[]>();
  for (const e of entities) adj.set(e.id, []);
  for (const l of links) {
    if (adj.has(l.fromId) && adj.has(l.toId)) {
      adj.get(l.fromId)!.push(l.toId);
      adj.get(l.toId)!.push(l.fromId);
    }
  }
  const queue: string[][] = [[fromId]];
  const visited = new Set<string>([fromId]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const last = path[path.length - 1];
    if (last === toId) return path;
    for (const next of adj.get(last) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }
  return [];
}

export interface PublicationChartBar {
  label: string;
  value: number;
  maxValue?: number;
  color?: string;
}

export function buildPublicationHtml(
  title: string,
  subtitle: string,
  sections: Array<{ heading: string; body: string }>,
  options?: {
    chartBars?: PublicationChartBar[];
    bibliography?: string[];
    statusLabel?: string;
    reviewerLabel?: string;
  }
): string {
  const esc = (raw: string) =>
    raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const bars = options?.chartBars ?? [];
  const chartSvg =
    bars.length > 0
      ? `<div class="chart-card">
<h3>Embedded Quantitative Snapshot</h3>
<svg viewBox="0 0 640 ${bars.length * 34 + 16}" width="100%" role="img" aria-label="Analytical comparison chart">
${bars
  .map((b, i) => {
    const max = b.maxValue ?? 100;
    const width = Math.max(4, Math.min(360, Math.round((b.value / max) * 360)));
    const y = i * 34 + 10;
    const fill = b.color || '#0F4C5C';
    return `<text x="8" y="${y + 16}" font-size="11" fill="#334155" font-family="Arial,sans-serif">${esc(b.label.slice(0, 28))}</text>
<rect x="200" y="${y + 4}" width="360" height="16" rx="3" fill="#E2E8F0" />
<rect x="200" y="${y + 4}" width="${width}" height="16" rx="3" fill="${fill}" />
<text x="572" y="${y + 16}" font-size="11" font-weight="bold" fill="#0F172A" font-family="monospace">${b.value}/${max}</text>`;
  })
  .join('\n')}
</svg>
</div>`
      : '';

  const sectionHtml = sections
    .map(
      (sec) =>
        `<section><h2>${esc(sec.heading)}</h2><p>${esc(sec.body).replace(/\n/g, '<br/>')}</p></section>`
    )
    .join('\n');

  const bibHtml =
    options?.bibliography && options.bibliography.length > 0
      ? `<section class="bib"><h2>Source Bibliography &amp; Evidence Annex</h2><ol>${options.bibliography
          .map((line) => `<li>${esc(line)}</li>`)
          .join('')}</ol></section>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 16px; line-height: 1.55; }
  main { max-width: 820px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 40px; }
  header { border-bottom: 2px solid #0f4c5c; padding-bottom: 16px; margin-bottom: 24px; }
  .eyebrow { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #0f4c5c; font-weight: 700; margin: 0 0 6px; }
  h1 { font-size: 26px; margin: 0 0 8px; color: #0f172a; }
  .meta { font-size: 12px; color: #475569; margin: 0; }
  .badge { display: inline-block; margin-top: 10px; font-size: 11px; font-weight: 700; padding: 3px 8px; border-radius: 4px; background: #e6f4f7; color: #0f4c5c; border: 1px solid #b6dfe8; }
  h2 { font-size: 15px; color: #0f172a; margin: 22px 0 8px; border-left: 3px solid #0f4c5c; padding-left: 10px; }
  p { font-size: 13px; color: #334155; margin: 0 0 12px; }
  .chart-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; }
  .chart-card h3 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #475569; margin: 0 0 10px; }
  .bib { margin-top: 28px; padding-top: 14px; border-top: 1px solid #cbd5e1; }
  .bib ol { font-size: 12px; color: #475569; padding-left: 20px; }
  .bib li { margin-bottom: 6px; }
</style>
</head>
<body>
<main>
<header>
  <p class="eyebrow">Meridian Desk · Intelligence Publication</p>
  <h1>${esc(title)}</h1>
  <p class="meta">${esc(subtitle)}</p>
  ${options?.statusLabel ? `<span class="badge">Status: ${esc(options.statusLabel)}${options.reviewerLabel ? ` · Reviewer: ${esc(options.reviewerLabel)}` : ''}</span>` : ''}
</header>
${chartSvg}
${sectionHtml}
${bibHtml}
</main>
</body>
</html>`;
}
