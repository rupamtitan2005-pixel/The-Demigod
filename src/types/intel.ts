export type NavSection =
  | 'overview'
  | 'countries'
  | 'library'
  | 'maps'
  | 'gods-eye'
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
  | 'collection'
  | 'admiralty'
  | 'headers'
  | 'geo'
  | 'pivots'
  | 'graph'
  | 'synthesis';

export type LabTab =
  | 'engine'
  | 'causal'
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

export type AiDraftReviewStatus =
  | 'Pending Human Review'
  | 'Reviewed & Accepted'
  | 'Rejected';

export interface AiProvenanceMetadata {
  isAiDraft: boolean;
  reviewStatus: AiDraftReviewStatus;
  aiModel?: string;
  generatedAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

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
  aiDraftMeta?: AiProvenanceMetadata;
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
  aiDraftMeta?: AiProvenanceMetadata;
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
  aiDraftMeta?: AiProvenanceMetadata;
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
  lat?: number;
  lng?: number;
  entitySubtype?: string;
  observedAt?: string;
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
  aiDraftMeta?: AiProvenanceMetadata;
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
  aiDraftMeta?: AiProvenanceMetadata;
  scores: Record<string, AchCellScore>;
}

export interface AchMatrix {
  id: string;
  title: string;
  question: string;
  countryId?: string;
  caseId?: string;
  updatedAt: string;
  aiDraftMeta?: AiProvenanceMetadata;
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
  aiDraftMeta?: AiProvenanceMetadata;
  updatedAt: string;
}

export type RequirementPriority = 'PIR' | 'IR';
export type RequirementStatus = 'Open' | 'Partially Met' | 'Satisfied' | 'Gap';

export interface InformationRequirement {
  id: string;
  question: string;
  priority: RequirementPriority;
  domain: string;
  status: RequirementStatus;
  rationale: string;
  linkedEvidenceIds: string[];
  gapNote?: string;
  aiDraftMeta?: AiProvenanceMetadata;
}

export type EvidenceOriginModule =
  | 'Research Archive'
  | 'OSINT Public Source'
  | 'HUMINT'
  | 'Country Dossier'
  | 'Live News'
  | 'Early Warning'
  | 'Timeline'
  | 'GEOINT Pin'
  | 'Custom Public Source';

export interface NormalizedEvidenceItem {
  id: string;
  sourceOriginId?: string;
  originModule: EvidenceOriginModule;
  title: string;
  summary: string;
  classification: EvidenceClass;
  source: string;
  sourceUrl?: string;
  dateStr: string;
  author: string;
  reliability: SourceReliability;
  credibility: InfoCredibility;
  independentGroup: string;
  missingProvenance: Array<'source' | 'date' | 'author' | 'reliability'>;
  stance?: 'Supports Judgment' | 'Contradicts Judgment' | 'Diagnostic / Neutral';
  aiDraftMeta?: AiProvenanceMetadata;
}

export interface ContradictionRecord {
  id: string;
  kind: 'Cross-Source Conflict' | 'Credibility Mismatch' | 'Temporal Divergence' | 'Analytical Challenge';
  severity: 'High' | 'Moderate';
  description: string;
  linkedEvidenceIds: string[];
  resolutionStatus: 'Unresolved' | 'Investigating' | 'Resolved';
  resolutionNote?: string;
  aiDraftMeta?: AiProvenanceMetadata;
}

export interface InformationGapRecord {
  id: string;
  description: string;
  domain: string;
  severity: 'Critical' | 'Moderate' | 'Minor';
  linkedRequirementId?: string;
  collectionPlan: string;
  status: 'Open' | 'Collecting' | 'Closed';
  aiDraftMeta?: AiProvenanceMetadata;
}

export type CausalNodeRole = 'Driver' | 'Mechanism' | 'Condition' | 'Outcome' | 'Confounder';

export interface CausalNode {
  id: string;
  label: string;
  role: CausalNodeRole;
  domain: string;
  evidenceIds: string[];
  confidence: ConfidenceRating;
  x?: number;
  y?: number;
}

export interface CausalEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  polarity: '+' | '-';
  strength: 'Direct' | 'Indirect' | 'Moderating';
  mechanism: string;
  lagHorizon?: string;
  evidenceIds: string[];
  sourceCitation?: string;
  isAssumed: boolean;
}

export interface ConfidenceAssumptionEntry {
  id: string;
  statement: string;
  criticality: 'Keystone' | 'Supporting' | 'Contextual';
  plausibility: 'High' | 'Moderate' | 'Low';
  impactIfFalse: 'Invalidates Conclusion' | 'Shifts Confidence Down' | 'Minor Adjustment';
  status: 'Active' | 'Validated' | 'Weakened' | 'Falsified';
  linkedEvidenceIds: string[];
  aiDraftMeta?: AiProvenanceMetadata;
}

export interface InvestigationIndicator {
  id: string;
  title: string;
  domain: WarningCategory;
  polarity: 'Confirming' | 'Disconfirming';
  threshold: string;
  baseline: string;
  currentReading: string;
  linkedHypothesisCode?: string;
  promotedAlertId?: string;
  status: 'Watching' | 'Triggered' | 'Cleared';
  aiDraftMeta?: AiProvenanceMetadata;
}

export interface IntelligenceInvestigation {
  id: string;
  title: string;
  intelligenceQuestion: string;
  scopeNote: string;
  countryId?: string;
  caseId?: string;
  createdAt: string;
  updatedAt: string;
  requirements: InformationRequirement[];
  evidencePool: NormalizedEvidenceItem[];
  contradictions: ContradictionRecord[];
  gaps: InformationGapRecord[];
  linkedAchMatrixId?: string;
  linkedConclusionId?: string;
  linkedScenarioIds: string[];
  linkedRiskIds: string[];
  causalNodes: CausalNode[];
  causalEdges: CausalEdge[];
  assumptions: ConfidenceAssumptionEntry[];
  indicators: InvestigationIndicator[];
  analystJudgment: string;
  executiveBriefSummary: string;
  judgmentProbabilityPct: number;
  judgmentConfidence: ConfidenceRating;
  supportingEvidenceIds: string[];
  contradictoryEvidenceIds: string[];
  aiDraftMeta?: AiProvenanceMetadata;
  humanApprovedBy?: string;
  humanApprovedAt?: string;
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

export type PublicOsintSourceType =
  | 'Government Website'
  | 'International Organization'
  | 'Official Statistics'
  | 'Public News Feed'
  | 'Academic Publication'
  | 'Corporate Disclosure'
  | 'Trade Database'
  | 'Open Registry'
  | 'Permitted Public Source';

export type SourceOriginLayer =
  | 'Primary Source'
  | 'Secondary Reporting'
  | 'Analyst Interpretation';

export type OsintProcessingStatus =
  | 'Collected'
  | 'Extracted'
  | 'Translated'
  | 'Entities Extracted'
  | 'Verified'
  | 'Policy Blocked'
  | 'Unavailable';

export type RobotsPolicyStatus =
  | 'Permitted'
  | 'Disallowed by robots.txt'
  | 'Auth Required'
  | 'Noindex / Restricted'
  | 'Unavailable'
  | 'Manual Public Excerpt';

export interface PublicOsintEntity {
  id: string;
  name: string;
  type: EntityType;
  role: string;
}

export interface PublicOsintEvent {
  id: string;
  date: string;
  title: string;
  category: TimelineCategory;
  description: string;
  location?: string;
}

export interface PublicOsintRecord {
  id: string;
  title: string;
  sourceUrl: string;
  canonicalUrl: string;
  sourceName: string;
  sourceType: PublicOsintSourceType;
  sourceLayer: SourceOriginLayer;
  countryId?: string;
  countryLabel: string;
  subjectTags: string[];
  publishedAt: string;
  collectedAt: string;
  language: string;
  originalText: string;
  translatedText?: string;
  translatedLanguage?: string;
  analystInterpretation: string;
  processingStatus: OsintProcessingStatus;
  robotsStatus: RobotsPolicyStatus;
  complianceNote: string;
  reliability: SourceReliability;
  credibility: InfoCredibility;
  confidence: ConfidenceRating;
  contentHash: string;
  duplicateOfId?: string;
  extractedEntities: PublicOsintEntity[];
  extractedEvents: PublicOsintEvent[];
  linkedCaseId?: string;
  linkedInvestigationId?: string;
  humanVerifiedBy?: string;
  humanVerifiedAt?: string;
  aiDraftMeta?: AiProvenanceMetadata;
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
  osintRecords?: PublicOsintRecord[];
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
  investigations?: IntelligenceInvestigation[];
}
