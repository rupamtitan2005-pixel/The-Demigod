import {
  COUNTRY_PARAMETERS,
  EVIDENCE_CLASSES,
  type ConfidenceRating,
  type CountryProfile,
  type EvidenceClass,
  type PestleBoard,
  type RiskDependencyItem,
  type ScenarioModel,
  type SwotBoard,
} from '../types/intel';

export interface GeneratedScenarioDraft {
  title: string;
  branchType: string;
  horizon: string;
  confidence: ConfidenceRating;
  probabilityBand: string;
  assumptions: string[];
  projectedOutcomes: string[];
  watchIndicators: string[];
}

export interface ScenarioGenerationResponse {
  overview: string;
  scenarios: GeneratedScenarioDraft[];
  generatedAt: string;
}

export interface SimulationResponse {
  simulationSummary: string;
  updatedConfidence: ConfidenceRating;
  forecastShift: string;
  brokenAssumptions: Array<{
    assumption: string;
    whyItBreaks: string;
    severity: string;
  }>;
  cascadingEffects: Array<{
    order: string;
    domain: string;
    effect: string;
  }>;
  recommendedWatchIndicators: string[];
  generatedAt: string;
}

export interface AssumptionsAnalysisResponse {
  critiqueSummary: string;
  hiddenAssumptions: string[];
  competingExplanations: string[];
  unansweredQuestions: string[];
  suggestedEvidenceClass: EvidenceClass;
  generatedAt: string;
}

export interface RiskDraftItem {
  domain: RiskDependencyItem['domain'];
  subject: string;
  dependencyOrRisk: string;
  exposure: RiskDependencyItem['exposure'];
  likelihood: RiskDependencyItem['likelihood'];
  mitigationNote: string;
}

export interface ExecutiveBriefResponse {
  keyJudgments: string[];
  criticalAssumptions: string[];
  shortTermForecast: string;
  watchlistPriorities: string[];
  generatedAt: string;
}

export function buildCountryContext(country?: CountryProfile): string {
  if (!country) return '';
  const indicators = country.indicators
    .map((i) => `- ${i.label}: ${i.value}${i.unit ? ` ${i.unit}` : ''} (${i.year})`)
    .join('\n');
  const params = COUNTRY_PARAMETERS.map((meta) => {
    const entry = country.parameters[meta.key];
    return entry?.notes ? `${meta.label}: ${entry.notes}` : '';
  })
    .filter(Boolean)
    .join('\n');
  return [
    `Country: ${country.name} (${country.isoCode}) — ${country.region}, Capital: ${country.capital}`,
    `Confidence: ${country.confidenceRating}`,
    `Overview: ${country.overview}`,
    `Analyst Assessment: ${country.analystAssessment}`,
    indicators ? `Indicators:\n${indicators}` : '',
    params ? `Dossier Parameters:\n${params}` : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 8000);
}

export function normalizeConfidence(raw: string): ConfidenceRating {
  const lower = raw.toLowerCase();
  if (lower.includes('high')) return 'High';
  if (lower.includes('low')) return 'Low';
  return 'Moderate';
}

export function normalizeEvidenceClass(raw: string): EvidenceClass {
  const match = EVIDENCE_CLASSES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  return match ?? 'Analytical inference';
}

const VALID_DOMAINS: RiskDependencyItem['domain'][] = [
  'Political',
  'Economic',
  'Energy',
  'Trade',
  'Environmental',
  'Maritime',
];

export function normalizeRiskDomain(raw: string): RiskDependencyItem['domain'] {
  const match = VALID_DOMAINS.find((d) => d.toLowerCase() === raw.trim().toLowerCase());
  return match ?? 'Economic';
}

export function normalizeLevel(raw: string): 'High' | 'Moderate' | 'Low' {
  const lower = raw.toLowerCase();
  if (lower.includes('high')) return 'High';
  if (lower.includes('low')) return 'Low';
  return 'Moderate';
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function generateScenariosAi(payload: {
  topic: string;
  countryName: string;
  countryContext: string;
  horizon: string;
  existingAssumptions?: string;
}): Promise<ScenarioGenerationResponse> {
  const raw = await postJson<ScenarioGenerationResponse>('/api/ai/scenario', payload);
  return {
    ...raw,
    scenarios: (raw.scenarios ?? []).map((s) => ({
      ...s,
      confidence: normalizeConfidence(s.confidence || 'Moderate'),
    })),
  };
}

export async function runScenarioSimulationAi(payload: {
  scenario: Pick<
    ScenarioModel,
    'title' | 'horizon' | 'confidence' | 'assumptions' | 'projectedOutcomes' | 'watchIndicators'
  >;
  shockPrompt: string;
  countryContext: string;
}): Promise<SimulationResponse> {
  const raw = await postJson<SimulationResponse>('/api/ai/simulate', payload);
  return {
    ...raw,
    updatedConfidence: normalizeConfidence(raw.updatedConfidence || 'Moderate'),
  };
}

export async function analyzeAssumptionsAi(payload: {
  title: string;
  facts: string;
  existingAssumptions: string;
  countryContext: string;
}): Promise<AssumptionsAnalysisResponse> {
  const raw = await postJson<AssumptionsAnalysisResponse>('/api/ai/assumptions', payload);
  return {
    ...raw,
    suggestedEvidenceClass: normalizeEvidenceClass(raw.suggestedEvidenceClass || ''),
  };
}

export async function generateSwotAi(countryName: string, countryContext: string): Promise<SwotBoard> {
  const res = await postJson<{ data: SwotBoard }>('/api/ai/matrix', {
    mode: 'swot',
    countryName,
    countryContext,
  });
  return res.data;
}

export async function generatePestleAi(
  countryName: string,
  countryContext: string
): Promise<PestleBoard> {
  const res = await postJson<{ data: PestleBoard }>('/api/ai/matrix', {
    mode: 'pestle',
    countryName,
    countryContext,
  });
  return res.data;
}

export async function generateRisksAi(
  countryName: string,
  countryContext: string
): Promise<RiskDraftItem[]> {
  const res = await postJson<{ data: { risks: RiskDraftItem[] } }>('/api/ai/matrix', {
    mode: 'risk',
    countryName,
    countryContext,
  });
  return (res.data?.risks ?? []).map((r) => ({
    ...r,
    domain: normalizeRiskDomain(r.domain),
    exposure: normalizeLevel(r.exposure),
    likelihood: normalizeLevel(r.likelihood),
  }));
}

export async function generateExecutiveBriefAi(
  title: string,
  sectionsText: string
): Promise<ExecutiveBriefResponse> {
  return postJson<ExecutiveBriefResponse>('/api/ai/executive-brief', {
    title,
    sectionsText,
  });
}

export interface CountryBriefResponse {
  executiveSummary: string;
  strategicOutlook: string;
  geopoliticalVulnerabilities: string[];
  criticalInfrastructure: string;
  diplomaticSecurityStance: string;
  keyWatchpoints: string[];
  analystConfidence: 'High' | 'Moderate' | 'Low';
  confidenceRationale: string;
  generatedAt: string;
}

export async function generateCountryBriefAi(payload: {
  countryName: string;
  isoCode?: string;
  region?: string;
  capital?: string;
  existingOverview?: string;
  parametersSummary?: string;
}): Promise<CountryBriefResponse> {
  return postJson<CountryBriefResponse>('/api/ai/country-brief', payload);
}

export interface TranslationLanguage {
  code: string;
  label: string;
  speechLocale: string;
}

export const TRANSLATION_LANGUAGES: TranslationLanguage[] = [
  { code: 'en', label: 'English', speechLocale: 'en-US' },
  { code: 'hi', label: 'Hindi', speechLocale: 'hi-IN' },
  { code: 'es', label: 'Spanish', speechLocale: 'es-ES' },
  { code: 'fr', label: 'French', speechLocale: 'fr-FR' },
  { code: 'ar', label: 'Arabic', speechLocale: 'ar-SA' },
  { code: 'zh', label: 'Chinese (Simplified)', speechLocale: 'zh-CN' },
  { code: 'ru', label: 'Russian', speechLocale: 'ru-RU' },
  { code: 'de', label: 'German', speechLocale: 'de-DE' },
  { code: 'pt', label: 'Portuguese', speechLocale: 'pt-BR' },
  { code: 'ja', label: 'Japanese', speechLocale: 'ja-JP' },
  { code: 'ko', label: 'Korean', speechLocale: 'ko-KR' },
  { code: 'bn', label: 'Bengali', speechLocale: 'bn-IN' },
  { code: 'nl', label: 'Dutch', speechLocale: 'nl-NL' },
  { code: 'tr', label: 'Turkish', speechLocale: 'tr-TR' },
  { code: 'ur', label: 'Urdu', speechLocale: 'ur-PK' },
  { code: 'fa', label: 'Persian (Farsi)', speechLocale: 'fa-IR' },
  { code: 'uk', label: 'Ukrainian', speechLocale: 'uk-UA' },
  { code: 'ms', label: 'Malay', speechLocale: 'ms-MY' },
  { code: 'sw', label: 'Swahili', speechLocale: 'sw-KE' },
  { code: 'dz', label: 'Dzongkha (Bhutan)', speechLocale: 'en-US' },
];

export interface TranslateResponse {
  translatedText: string;
  detectedLanguage: string;
  targetLanguage: string;
  generatedAt: string;
}

export async function translateTextAi(payload: {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
}): Promise<TranslateResponse> {
  return postJson<TranslateResponse>('/api/ai/translate', payload);
}

export function normalizeCallRoomId(label: string): string {
  const raw = (label || '').trim();
  const sixDigits = raw.match(/^(?:room\s*)?(\d{3})[-\s]?(\d{3})$/i);
  if (sixDigits) {
    return `${sixDigits[1]}-${sixDigits[2]}`;
  }
  if (/^MeridianDesk-/i.test(raw)) {
    const suffix = raw
      .replace(/^MeridianDesk-/i, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return `MeridianDesk-${suffix || 'Command-Briefing'}`;
  }
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `MeridianDesk-${cleaned || 'Command-Briefing'}`;
}

export function buildConferenceRoomId(label: string): string {
  return normalizeCallRoomId(label);
}

export function buildConferenceRoomUrl(roomId: string, audioOnly = false): string {
  const safeRoom = encodeURIComponent(roomId.replace(/[^a-zA-Z0-9_-]/g, '-'));
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://meridian-desk.local';
  const paramMode = audioOnly ? 'call' : 'video';
  return `${origin}/?callRoom=${safeRoom}&callMode=${paramMode}`;
}

export type AutofillKind =
  | 'case'
  | 'country'
  | 'research'
  | 'timeline'
  | 'humint'
  | 'ach'
  | 'ach_row'
  | 'conclusion'
  | 'evidence_link'
  | 'backtest'
  | 'warning'
  | 'entity'
  | 'link'
  | 'club_member'
  | 'geoint_pin';

export interface AutofillResponse {
  kind: AutofillKind;
  fields: Record<string, unknown>;
  generatedAt: string;
}

export async function autofillEntryAi(payload: {
  kind: AutofillKind;
  prompt: string;
  context?: string;
}): Promise<AutofillResponse> {
  return postJson<AutofillResponse>('/api/ai/autofill', payload);
}

export interface AchAssistCellPair {
  hypCode: string;
  score: 'CC' | 'C' | 'I' | 'II' | 'N/A';
}

export interface AchSuggestedRow {
  statement: string;
  infoType: 'Statement' | 'Report' | 'Assumption' | 'Absence of Evidence';
  credibility: 'H' | 'M' | 'L';
  sourceRef: string;
  cellScores: AchAssistCellPair[];
}

export interface AchAssistResponse {
  mode: 'suggest_rows' | 'evaluate_cells';
  suggestedRows?: AchSuggestedRow[];
  rationale?: string;
  cellUpdates?: Array<{ rowId: string; cellScores: AchAssistCellPair[] }>;
  generatedAt: string;
}

export async function runAchAssistAi(payload: {
  mode: 'suggest_rows' | 'evaluate_cells';
  question: string;
  hypotheses: Array<{ id: string; code: string; label: string }>;
  existingRows: Array<{ id: string; statement: string; infoType: string; credibility: string }>;
  workspaceContext?: string;
}): Promise<AchAssistResponse> {
  return postJson<AchAssistResponse>('/api/ai/ach-assist', payload);
}

export interface RedTeamCritiqueResponse {
  critique: string;
  weakestAssumption: string;
  alternativeHypothesis: string;
  disconfirmingTrigger: string;
  suggestedAssumptions: string[];
  suggestedDisconfirmingIndicators: string[];
  generatedAt: string;
}

export async function runRedTeamCritiqueAi(payload: {
  title: string;
  conclusion: string;
  confidence: string;
  probabilityPct: number;
  supportingSummary: string;
  contradictorySummary: string;
  assumptions: string[];
  disconfirmingIndicators: string[];
}): Promise<RedTeamCritiqueResponse> {
  return postJson<RedTeamCritiqueResponse>('/api/ai/redteam-critique', payload);
}

export interface ParameterSynthesizeResponse {
  parameterKey: string;
  notes: string;
  evidenceClass:
    | 'Verified fact'
    | 'Multiple-source corroboration'
    | 'Single-source reporting'
    | 'Analytical inference'
    | 'Unverified claim'
    | 'Hypothesis';
  sources: string;
  generatedAt: string;
}

export async function synthesizeParameterAi(payload: {
  countryName: string;
  isoCode?: string;
  region?: string;
  capital?: string;
  parameterKey: string;
  parameterLabel: string;
  existingNotes?: string;
  existingSources?: string;
  overview?: string;
}): Promise<ParameterSynthesizeResponse> {
  return postJson<ParameterSynthesizeResponse>('/api/ai/parameter-synthesize', payload);
}

export type IntelStreamType = 'NEWS' | 'ALERTS' | 'OSINT' | 'GEOINT' | 'HUMINT';

export interface DailyIntelStreamDigest {
  stream: IntelStreamType;
  status: 'Normal' | 'Elevated' | 'Urgent';
  summary: string;
  keyItems: string[];
}

export type IntelCategoryType =
  | 'Geopolitics'
  | 'Cyber & Dark-Web Exposure'
  | 'Military & Security'
  | 'Economy & Trade'
  | 'Energy & Infrastructure'
  | 'Humanitarian & Hazards';

export type IntelBasisType = 'Verified Live Data' | 'Desk Record' | 'Analytical Assumption';

export interface CategorizedIntelItem {
  category: IntelCategoryType;
  title: string;
  summary: string;
  basis: IntelBasisType;
  source: string;
  severity: 'Low' | 'Elevated' | 'High' | 'Critical';
}

export interface DailyIntelDispatch {
  date: string;
  headline: string;
  threatLevel: 'Low' | 'Guarded' | 'Elevated' | 'High' | 'Critical';
  executiveSummary: string;
  streamDigests: DailyIntelStreamDigest[];
  categorizedItems?: CategorizedIntelItem[];
  liveFeedsUsed?: string[];
  priorityWatchpoints: string[];
  recommendedActions: string[];
  confidenceNote: string;
  generatedAt: string;
  automated?: boolean;
  sourceCounts: {
    news: number;
    cyber?: number;
    alerts: number;
    osint: number;
    geoint: number;
    humint: number;
  };
}

export async function generateDailyIntelDispatchAi(payload: {
  date?: string;
  automated?: boolean;
  news?: Array<{ title: string; source?: string }>;
  alerts?: Array<{ domain?: string; title: string; severity?: string }>;
  osint?: Array<{ title: string; summary?: string }>;
  geoint?: Array<{ title: string; category?: string; lat?: number; lng?: number }>;
  humint?: Array<{ alias?: string; reliability?: string; credibility?: string; summary?: string }>;
  countries?: Array<{ name: string; isoCode?: string; region?: string }>;
}): Promise<DailyIntelDispatch> {
  return postJson<DailyIntelDispatch>('/api/ai/daily-intel-dispatch', payload);
}

export async function parseTelemetrySearchAi(prompt: string): Promise<import('./telemetry').TelemetrySearchAiResponse> {
  return postJson<import('./telemetry').TelemetrySearchAiResponse>('/api/ai/telemetry-search', {
    prompt,
  });
}

export async function generateAssetDossierAi(payload: {
  callsign: string;
  type: string;
  organization?: string;
  registration?: string;
  aircraftOrVesselType?: string;
  originLabel?: string;
  destinationLabel?: string;
  country?: string;
  mmsi?: string;
  imo?: string;
  squawk?: string;
  military?: boolean;
}): Promise<import('./telemetry').AssetDossierAiResponse> {
  return postJson<import('./telemetry').AssetDossierAiResponse>('/api/ai/asset-dossier', payload);
}

export async function fetchLiveAssetDetails(params: {
  id: string;
  callsign: string;
  type: 'flight' | 'vessel' | 'satellite' | 'submarine' | 'train';
  hex?: string;
  reg?: string;
  org?: string;
  mmsi?: string;
  imo?: string;
  shipType?: string;
  dest?: string;
}): Promise<import('./telemetry').LiveAssetDetailsResponse> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, String(v));
  });
  const resp = await fetch(`/api/live/asset-details?${qs.toString()}`);
  const data = (await resp.json().catch(() => ({}))) as import('./telemetry').LiveAssetDetailsResponse & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(data.error || `Asset lookup failed (${resp.status})`);
  }
  return data;
}

export interface LiveRouteEnrichmentItem {
  origin?: string;
  originName?: string;
  destination?: string;
  destinationName?: string;
  rawRoute?: string;
  registration?: string;
  owner?: string;
  model?: string;
}

export async function enrichLiveRoutesBatch(
  items: Array<{ id: string; callsign: string; hex?: string }>
): Promise<{ routes: Record<string, LiveRouteEnrichmentItem>; enrichedAt: string }> {
  return postJson<{ routes: Record<string, LiveRouteEnrichmentItem>; enrichedAt: string }>(
    '/api/live/enrich-routes',
    { items }
  );
}

export interface ObservatoryBriefPayload {
  istDateLabel: string;
  istLabel: string;
  solarLngLabel: string;
  antipodalLngLabel: string;
  solarDeclinationDeg: number;
  solarHemisphere: string;
  istSiderealLabel: string;
  julianDate: number;
  dayOfYear: number;
  inspectLng: number;
  inspectLngLabel: string;
  localSolarLabel: string;
  solarNoonIstLabel: string;
  istOffsetLabel: string;
  deltaSolarDeg: string;
  daylightHint: string;
  activeFace: string;
  azimuthDeg: number;
  elevationDeg: number;
  sectorLabel: string;
  question?: string;
}

export interface ObservatoryBriefResponse {
  headline: string;
  solarZoneAssessment: string;
  geodeticSummary: string;
  strategicCorridors: Array<{
    name: string;
    role: string;
    alignmentNote: string;
  }>;
  daylightWindowNote: string;
  watchAreas: string[];
  answer: string;
  generatedAt: string;
}

export async function generateObservatoryBriefAi(
  payload: ObservatoryBriefPayload
): Promise<ObservatoryBriefResponse> {
  return postJson<ObservatoryBriefResponse>('/api/ai/observatory-brief', payload);
}

export interface TopicImagePayload {
  kind: 'country' | 'news' | 'intel';
  title: string;
  region?: string;
  summary?: string;
  subjectKey?: string;
  forceRegenerate?: boolean;
}

export interface TopicImageResponse {
  imageDataUrl: string;
  secondaryImageDataUrl?: string;
  compiledCaption?: string;
  attribution?: string;
  promptUsed: string;
  cacheKey: string;
  cached: boolean;
  generatedAt: string;
}

const TOPIC_IMG_STORE_PREFIX = 'meridian_ai_img_v1::';
const TOPIC_IMG_MEM_MAX = 36;
const topicImgMemoryCache = new Map<string, TopicImageResponse>();
const topicImgInFlight = new Map<string, Promise<TopicImageResponse>>();

export function buildTopicImageStorageKey(payload: TopicImagePayload): string {
  const base = payload.subjectKey?.trim()
    ? payload.subjectKey.trim()
    : `${payload.kind}::${payload.title.trim().toLowerCase()}::${(payload.region || '').trim().toLowerCase()}`;
  return base.slice(0, 140);
}

export function getCachedTopicImage(payload: TopicImagePayload): TopicImageResponse | null {
  const key = buildTopicImageStorageKey(payload);
  const mem = topicImgMemoryCache.get(key);
  if (mem) return mem;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(`${TOPIC_IMG_STORE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as TopicImageResponse;
        if (parsed?.imageDataUrl) {
          topicImgMemoryCache.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

function storeTopicImage(key: string, data: TopicImageResponse): void {
  if (topicImgMemoryCache.size >= TOPIC_IMG_MEM_MAX) {
    const oldest = topicImgMemoryCache.keys().next().value;
    if (oldest) topicImgMemoryCache.delete(oldest);
  }
  topicImgMemoryCache.set(key, data);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(`${TOPIC_IMG_STORE_PREFIX}${key}`, JSON.stringify(data));
    } catch {
      // sessionStorage full; keep in-memory cache
    }
  }
}

export async function generateTopicImageAi(payload: TopicImagePayload): Promise<TopicImageResponse> {
  const key = buildTopicImageStorageKey(payload);
  if (!payload.forceRegenerate) {
    const cached = getCachedTopicImage(payload);
    if (cached) return cached;
    const inflight = topicImgInFlight.get(key);
    if (inflight) return inflight;
  }

  const reqPromise = postJson<TopicImageResponse>('/api/ai/topic-image', {
    kind: payload.kind,
    title: payload.title,
    region: payload.region,
    summary: payload.summary,
    forceRegenerate: payload.forceRegenerate,
  })
    .then((res) => {
      storeTopicImage(key, res);
      return res;
    })
    .finally(() => {
      topicImgInFlight.delete(key);
    });

  topicImgInFlight.set(key, reqPromise);
  return reqPromise;
}

export function createAiDraftMeta(
  generatedAt?: string,
  aiModel = 'gemini-helium'
): import('../types/intel').AiProvenanceMetadata {
  return {
    isAiDraft: true,
    reviewStatus: 'Pending Human Review',
    aiModel,
    generatedAt,
  };
}

export type InvestigationAssistMode =
  | 'requirements'
  | 'causal'
  | 'contradictions_gaps'
  | 'indicators'
  | 'executive_brief';

export interface InvestigationAssistResponse {
  mode: InvestigationAssistMode;
  result: Record<string, unknown>;
  aiDraft: boolean;
  reviewStatus: 'Pending Human Review';
  aiModel: string;
  generatedAt: string;
}

export async function runInvestigationAssistAi(payload: {
  mode: InvestigationAssistMode;
  intelligenceQuestion: string;
  scopeNote?: string;
  evidenceSummary?: string;
}): Promise<InvestigationAssistResponse> {
  return postJson<InvestigationAssistResponse>('/api/ai/investigation-assist', payload);
}

export interface DiscoveredOsintHit {
  title: string;
  sourceUrl: string;
  canonicalUrl: string;
  sourceName: string;
  sourceType: import('../types/intel').PublicOsintSourceType;
  sourceLayer: import('../types/intel').SourceOriginLayer;
  publishedAt: string;
  snippet: string;
  language: string;
  providerId: string;
  complianceNote: string;
}

export interface DiscoverOsintResponse {
  query: string;
  providerId: string;
  hits: DiscoveredOsintHit[];
  warnings: string[];
  collectedAt: string;
}

export async function discoverPublicOsintApi(payload: {
  query: string;
  providerId: string;
  countryName?: string;
  limit?: number;
}): Promise<DiscoverOsintResponse> {
  return postJson<DiscoverOsintResponse>('/api/osint/discover', payload);
}

export interface FetchOsintUrlResponse {
  kind: 'document' | 'feed';
  sourceUrl: string;
  canonicalUrl: string;
  robotsStatus: import('../types/intel').RobotsPolicyStatus;
  complianceNote: string;
  collectedAt: string;
  title?: string;
  author?: string;
  publishedAt?: string;
  language?: string;
  originalText?: string;
  contentHash?: string;
  feedTitle?: string;
  feedType?: 'rss' | 'atom';
  items?: Array<{
    title: string;
    url: string;
    publishedAt: string;
    author: string;
    summary: string;
  }>;
}

export async function fetchPublicOsintUrlApi(payload: {
  url: string;
  respectRobots?: boolean;
}): Promise<FetchOsintUrlResponse> {
  return postJson<FetchOsintUrlResponse>('/api/osint/fetch', payload);
}

export interface ExtractOsintResponse {
  detectedLanguage: string;
  entities: Array<{
    name: string;
    type: import('../types/intel').EntityType;
    role: string;
  }>;
  events: Array<{
    date: string;
    title: string;
    category: import('../types/intel').TimelineCategory;
    description: string;
    location?: string;
  }>;
  analystDraftInterpretation: string;
  aiDraft: boolean;
  reviewStatus: 'Pending Human Review';
  aiModel: string;
  generatedAt: string;
}

export async function extractOsintEntitiesEventsAi(payload: {
  title: string;
  originalText: string;
  sourceUrl?: string;
  publishedAt?: string;
}): Promise<ExtractOsintResponse> {
  return postJson<ExtractOsintResponse>('/api/osint/extract', payload);
}

export interface TranslateOsintResponse {
  detectedLanguage: string;
  translatedTitle: string;
  translatedText: string;
  targetLanguage: string;
  aiDraft: boolean;
  reviewStatus: 'Pending Human Review';
  aiModel: string;
  generatedAt: string;
}

export async function translateOsintRecordAi(payload: {
  title: string;
  originalText: string;
  targetLanguage: string;
}): Promise<TranslateOsintResponse> {
  return postJson<TranslateOsintResponse>('/api/osint/translate', payload);
}

export interface CompareOsintResponse {
  convergenceSummary: string;
  agreements: string[];
  divergences: Array<{
    topic: string;
    primaryClaim: string;
    secondaryClaim: string;
    severity: 'High' | 'Moderate';
  }>;
  corroborationGap: string;
  aiDraft: boolean;
  reviewStatus: 'Pending Human Review';
  aiModel: string;
  generatedAt: string;
}

export async function compareOsintSourcesAi(
  records: Array<{
    id: string;
    title: string;
    sourceName: string;
    sourceLayer: string;
    publishedAt: string;
    originalText: string;
  }>
): Promise<CompareOsintResponse> {
  return postJson<CompareOsintResponse>('/api/osint/compare', { records });
}

