export type NavSection =
  | 'overview'
  | 'countries'
  | 'library'
  | 'maps'
  | 'analysis'
  | 'timeline'
  | 'reports'
  | 'news'
  | 'intels'
  | 'osint'
  | 'cases'
  | 'video'
  | 'translate'
  | 'chat'
  | 'warnings'
  | 'directorate'
  | 'club'
  | 'approvals'
  | 'guide';

export type OsintTab =
  | 'admiralty'
  | 'headers'
  | 'geo'
  | 'pivots'
  | 'graph'
  | 'synthesis';

export type LabTab =
  | 'compare'
  | 'risk'
  | 'swot'
  | 'scenarios'
  | 'framework'
  | 'ach'
  | 'conclusions';

export type CaseStatus = 'Active' | 'Review' | 'Archived';
export type CasePriority = 'High' | 'Elevated' | 'Routine';

export type MapPinCategory =
  | 'Infrastructure'
  | 'Maritime'
  | 'Aviation'
  | 'Facility'
  | 'Observation'
  | 'Meeting Point'
  | 'Energy'
  | 'Diplomatic'
  | 'Environment'
  | 'Trade Route';

export type SourceReliability = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type InfoCredibility = '1' | '2' | '3' | '4' | '5' | '6';

export type EntityType =
  | 'Country'
  | 'Organization'
  | 'Public Institution'
  | 'Company'
  | 'Person'
  | 'Event'
  | 'Location'
  | 'Infrastructure'
  | 'Document'
  | 'Research Claim'
  | 'Source'
  | 'Vessel'
  | 'Domain';

export type MessagePriority = 'Routine' | 'Priority' | 'Flash';

export type EvidenceClass =
  | 'Verified fact'
  | 'Multiple-source corroboration'
  | 'Single-source reporting'
  | 'Analytical inference'
  | 'Unverified claim'
  | 'Hypothesis';

export const EVIDENCE_CLASSES: EvidenceClass[] = [
  'Verified fact',
  'Multiple-source corroboration',
  'Single-source reporting',
  'Analytical inference',
  'Unverified claim',
  'Hypothesis',
];

export type CountryParameterKey =
  | 'geography'
  | 'demographics'
  | 'politics'
  | 'economy'
  | 'naturalResources'
  | 'energy'
  | 'transportation'
  | 'military'
  | 'foreignRelations'
  | 'trade'
  | 'technology'
  | 'foodWater'
  | 'society'
  | 'environment'
  | 'strategic';

export interface CountryParameterMeta {
  index: number;
  key: CountryParameterKey;
  label: string;
}

export const COUNTRY_PARAMETERS: CountryParameterMeta[] = [
  { index: 1, key: 'geography', label: 'Geography and physical environment' },
  { index: 2, key: 'demographics', label: 'Demographics and population' },
  { index: 3, key: 'politics', label: 'Political system and governance' },
  { index: 4, key: 'economy', label: 'Economy and financial structure' },
  { index: 5, key: 'naturalResources', label: 'Natural resources' },
  { index: 6, key: 'energy', label: 'Energy and electricity' },
  { index: 7, key: 'transportation', label: 'Transportation and infrastructure' },
  { index: 8, key: 'military', label: 'Military institutions and publicly documented capabilities' },
  { index: 9, key: 'foreignRelations', label: 'Foreign relations and diplomacy' },
  { index: 10, key: 'trade', label: 'International trade and dependencies' },
  { index: 11, key: 'technology', label: 'Technology and industrial capacity' },
  { index: 12, key: 'foodWater', label: 'Food and water security' },
  { index: 13, key: 'society', label: 'Society and human development' },
  { index: 14, key: 'environment', label: 'Environmental and climate vulnerabilities' },
  { index: 15, key: 'strategic', label: 'Strategic importance and geopolitical position' },
];

export type ConfidenceRating = 'High' | 'Moderate' | 'Low';

export interface ParameterEntry {
  notes: string;
  evidenceClass: EvidenceClass;
  sources: string;
}

export interface StatisticalIndicator {
  id: string;
  category: 'Economy' | 'Demographics' | 'Trade' | 'Energy' | 'Governance' | 'Environment';
  label: string;
  value: string;
  unit?: string;
  year: string;
  source: string;
}

export interface CountryProfile {
  id: string;
  name: string;
  isoCode: string;
  region: string;
  capital: string;
  lat: number;
  lng: number;
  watched: boolean;
  researchStatus: 'Active' | 'Completed' | 'Queued';
  confidenceRating: ConfidenceRating;
  overview: string;
  analystAssessment: string;
  updatedAt: string;
  indicators: StatisticalIndicator[];
  parameters: Record<CountryParameterKey, ParameterEntry>;
}

export type ResearchItemType =
  | 'Note'
  | 'Document'
  | 'PDF Ref'
  | 'Image Ref'
  | 'Web Link'
  | 'Question';

export interface ResearchItem {
  id: string;
  title: string;
  countryId?: string;
  caseId?: string;
  projectTag: string;
  itemType: ResearchItemType;
  evidenceClass: EvidenceClass;
  facts: string;
  assumptions: string;
  competingExplanations: string[];
  unansweredQuestion: string;
  sourceUrl: string;
  citationAuthor: string;
  citationYear: string;
  tags: string[];
  extractedEntities?: Array<{ name: string; type: string }>;
  extractedDates?: string[];
  extractedLocations?: string[];
  extractedTables?: Array<{ title: string; headers: string[]; rows: string[][] }>;
  rawExcerpt?: string;
  createdAt: string;
  updatedAt: string;
}

export type TimelineCategory =
  | 'Political'
  | 'Economic'
  | 'Diplomatic'
  | 'Infrastructure'
  | 'Security'
  | 'Environmental';

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  category: TimelineCategory;
  countryId?: string;
  description: string;
  evidenceClass: EvidenceClass;
  sourceRef: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  action: string;
  target: string;
  detail: string;
}

export type WarningCategory =
  | 'Economic deterioration'
  | 'Trade flow shift'
  | 'Natural disaster'
  | 'Political development'
  | 'Energy disruption'
  | 'Maritime disruption'
  | 'Government policy change'
  | 'Diplomatic tension';

export const WARNING_CATEGORIES: WarningCategory[] = [
  'Economic deterioration',
  'Trade flow shift',
  'Natural disaster',
  'Political development',
  'Energy disruption',
  'Maritime disruption',
  'Government policy change',
  'Diplomatic tension',
];

export type WarningStatus = 'Open' | 'Acknowledged' | 'Escalated' | 'Resolved';

export interface IndicatorAlert {
  id: string;
  countryId: string;
  indicator: string;
  title: string;
  changeNote: string;
  severity: 'High' | 'Elevated' | 'Info';
  date: string;
  acknowledged: boolean;
  category?: WarningCategory;
  sourceReported?: string;
  sourceReliability?: SourceReliability;
  previousBaseline?: string;
  currentReading?: string;
  status?: WarningStatus;
}

export interface CalendarTask {
  id: string;
  title: string;
  dueDate: string;
  countryId?: string;
  caseId?: string;
  ownerId: string;
  completed: boolean;
}

export interface SwotBoard {
  strengths: string[];
  weaknesses: string[];
  opportunities: string[];
  threats: string[];
}

export interface PestleBoard {
  political: string[];
  economic: string[];
  social: string[];
  technological: string[];
  legal: string[];
  environmental: string[];
}

export interface RiskDependencyItem {
  id: string;
  countryId: string;
  domain: 'Political' | 'Economic' | 'Energy' | 'Trade' | 'Environmental' | 'Maritime';
  subject: string;
  dependencyOrRisk: string;
  exposure: 'High' | 'Moderate' | 'Low';
  likelihood: 'High' | 'Moderate' | 'Low';
  mitigationNote: string;
}

export interface ScenarioModel {
  id: string;
  title: string;
  countryId?: string;
  horizon: string;
  assumptions: string[];
  projectedOutcomes: string[];
  watchIndicators: string[];
  confidence: ConfidenceRating;
}

export interface FrameworkCriterion {
  id: string;
  label: string;
  weight: number;
}

export interface FrameworkScoreRow {
  countryId: string;
  scores: Record<string, number>;
}

export interface AgentProfile {
  id: string;
  name: string;
  role: string;
  unit: string;
  avatarUrl: string;
  initials: string;
}

export interface CaseNote {
  id: string;
  authorId: string;
  timestamp: string;
  category: 'Field Note' | 'Imagery Review' | 'Source Debrief' | 'OSINT Find' | 'News Clip';
  text: string;
}

export interface IntelCase {
  id: string;
  code: string;
  title: string;
  region: string;
  status: CaseStatus;
  priority: CasePriority;
  leadId: string;
  summary: string;
  updatedAt: string;
  notes: CaseNote[];
}

export interface MapPin {
  id: string;
  caseId: string;
  title: string;
  category: MapPinCategory;
  lat: number;
  lng: number;
  notes: string;
  capturedAt: string;
  confidence: 'Verified' | 'Probable' | 'Unverified';
  addedById: string;
}

export interface MapOverlay {
  id: string;
  caseId: string;
  title: string;
  type: 'circle' | 'corridor';
  points: Array<{ lat: number; lng: number }>;
  radiusMeters?: number;
  notes: string;
  color: string;
}

export interface HumintSource {
  id: string;
  caseId: string;
  codename: string;
  roleDescription: string;
  reliability: SourceReliability;
  credibility: InfoCredibility;
  lastContact: string;
  handlerId: string;
  linkedPinId?: string;
  debriefSummary: string;
  handlingNotes: string;
  corroborationStatus: 'Corroborated' | 'Pending Check' | 'Single Source';
}

export interface IntelEntity {
  id: string;
  caseId: string;
  name: string;
  type: EntityType;
  notes: string;
  x: number;
  y: number;
}

export interface EntityLink {
  id: string;
  caseId: string;
  fromId: string;
  toId: string;
  relationship: string;
  confidence: 'Confirmed' | 'Assessed' | 'Possible';
  source?: string;
  date?: string;
  explanation?: string;
}

export interface NewsSourceLink {
  url: string;
  title: string;
}

export interface NewsDispatch {
  id: string;
  caseId?: string;
  query: string;
  region: string;
  focus: string;
  summary: string;
  sources: NewsSourceLink[];
  generatedAt: string;
  savedById: string;
}

export interface CommsReply {
  id: string;
  authorId: string;
  timestamp: string;
  text: string;
}

export interface CommsMessage {
  id: string;
  channelId: string;
  authorId: string;
  timestamp: string;
  priority: MessagePriority;
  text: string;
  linkedCaseId?: string;
  linkedPinId?: string;
  replies: CommsReply[];
}

export interface CommsChannel {
  id: string;
  name: string;
  description: string;
  caseId?: string;
}

export interface BriefAnalysis {
  executiveSummary: string;
  keyEntities: Array<{ name: string; type: string; role: string }>;
  timeline: Array<{ dateOrTime: string; event: string }>;
  contradictionsAndGaps: string[];
  recommendedNextSteps: string[];
  suggestedAdmiraltyNotes: string;
}

export type ReportReviewStatus = 'Draft' | 'In Review' | 'Approved';

export interface ReportVersionRecord {
  id: string;
  reportKey: string;
  versionNumber: number;
  title: string;
  templateType: string;
  status: ReportReviewStatus;
  savedAt: string;
  savedBy: string;
  reviewedBy?: string;
  reviewNote?: string;
  sections: Array<{ heading: string; body: string }>;
}

export interface HistoricalObservation {
  id: string;
  caseId: string;
  title: string;
  locationLabel: string;
  lat: number;
  lng: number;
  baselineDate: string;
  currentDate: string;
  baselineSummary: string;
  currentSummary: string;
  detectedChange: string;
  changeSeverity: 'Major' | 'Moderate' | 'Minor';
}

export type DirectorateRoleId =
  | 'strategic'
  | 'osint'
  | 'geoint'
  | 'economic'
  | 'risk'
  | 'redteam'
  | 'document'
  | 'editorial';

export interface DirectorateCitation {
  refId: string;
  refType: string;
  title: string;
  evidenceNote: string;
}

export interface DirectorateRunRecord {
  id: string;
  roleId: DirectorateRoleId;
  roleLabel: string;
  question: string;
  scopeLabel: string;
  summary: string;
  findings: Array<{ heading: string; detail: string; confidence: ConfidenceRating }>;
  citations: DirectorateCitation[];
  gapsAndUncertainties: string[];
  recommendedActions: string[];
  confidenceRating: ConfidenceRating;
  createdAt: string;
}

export type ClubTier = 'Owner' | 'Senior Fellow' | 'Analyst' | 'Collaborator';
export type ClubMemberStatus = 'Active' | 'On Mission' | 'Offline';

export interface ClubMemberRecord {
  id: string;
  uid?: string;
  displayName: string;
  designation: string;
  unit: string;
  clubTier: ClubTier;
  statusBadge: ClubMemberStatus;
  bio: string;
  specialties: string[];
  avatarUrl?: string;
  initials: string;
  lastAction?: string;
  actionsCount?: number;
  joinedAtIso: string;
  lastActiveIso: string;
  isLiveAccount?: boolean;
}

export interface ClubActivityEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorDesignation: string;
  actionType: string;
  target: string;
  detail: string;
  section: string;
  timestampIso: string;
  source: 'cloud' | 'workspace' | 'governance';
}

export type AchEvidenceType = 'Statement' | 'Report' | 'Assumption' | 'Absence of Evidence';
export type AchCredibility = 'H' | 'M' | 'L';
export type AchCellScore = 'CC' | 'C' | 'I' | 'II' | 'N/A';

export interface AchHypothesis {
  id: string;
  code: string;
  label: string;
  priorPct: number;
}

export interface AchEvidenceRow {
  id: string;
  statement: string;
  infoType: AchEvidenceType;
  credibility: AchCredibility;
  sourceRef: string;
  sourceReliability?: SourceReliability;
  dateStr?: string;
  scores: Record<string, AchCellScore>;
}

export interface AchMatrix {
  id: string;
  title: string;
  question: string;
  countryId?: string;
  caseId?: string;
  updatedAt: string;
  hypotheses: AchHypothesis[];
  evidenceRows: AchEvidenceRow[];
}

export interface EvidenceLinkRef {
  id: string;
  label: string;
  sourceType: 'Research' | 'HUMINT' | 'Alert' | 'Pin' | 'Custom';
  evidenceClass: EvidenceClass;
  reliability: SourceReliability;
  dateStr: string;
  sourceRef: string;
  independentGroup: string;
}

export interface RedTeamChallenge {
  id: string;
  reviewer: string;
  createdAt: string;
  critique: string;
  weakestAssumption: string;
  alternativeHypothesis: string;
  disconfirmingTrigger: string;
  status: 'Open' | 'Addressed' | 'Revised';
}

export interface EvidenceConclusion {
  id: string;
  title: string;
  conclusion: string;
  countryId?: string;
  caseId?: string;
  confidence: ConfidenceRating;
  probabilityPct: number;
  assumptions: string[];
  disconfirmingIndicators: string[];
  supportingEvidence: EvidenceLinkRef[];
  contradictoryEvidence: EvidenceLinkRef[];
  redTeamReviews: RedTeamChallenge[];
  updatedAt: string;
}

export type ForecastBacktestOutcome = 'Pending' | 'Occurred' | 'Did Not Occur';

export interface ForecastBacktestRecord {
  id: string;
  question: string;
  countryId?: string;
  horizon: string;
  forecastDate: string;
  predictedPct: number;
  rangeLow?: number;
  rangeHigh?: number;
  outcome: ForecastBacktestOutcome;
  resolvedDate?: string;
  actualNotes?: string;
}

export interface WorkspaceState {
  activeCaseId: string;
  activeCountryId: string;
  cases: IntelCase[];
  countries: CountryProfile[];
  researchItems: ResearchItem[];
  timelineEvents: TimelineEvent[];
  auditLog: AuditEntry[];
  alerts: IndicatorAlert[];
  calendarTasks: CalendarTask[];
  swotByCountry: Record<string, SwotBoard>;
  pestleByCountry: Record<string, PestleBoard>;
  riskDependencies: RiskDependencyItem[];
  scenarios: ScenarioModel[];
  frameworkCriteria: FrameworkCriterion[];
  frameworkScores: FrameworkScoreRow[];
  pins: MapPin[];
  overlays: MapOverlay[];
  humintSources: HumintSource[];
  entities: IntelEntity[];
  links: EntityLink[];
  newsDispatches: NewsDispatch[];
  channels: CommsChannel[];
  messages: CommsMessage[];
  completedGuideSteps: string[];
  reportVersions?: ReportVersionRecord[];
  historicalObservations?: HistoricalObservation[];
  directorateRuns?: DirectorateRunRecord[];
  clubMembers?: ClubMemberRecord[];
  achMatrices?: AchMatrix[];
  conclusions?: EvidenceConclusion[];
  forecastBacktests?: ForecastBacktestRecord[];
}
