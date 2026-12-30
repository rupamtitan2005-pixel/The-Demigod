import type { WorkspaceState } from '../types/intel';

export type SliceKey =
  | 'meta'
  | 'cases'
  | 'countries'
  | 'researchItems'
  | 'geo'
  | 'analysis'
  | 'intel';

export const SLICE_KEYS: SliceKey[] = [
  'meta',
  'cases',
  'countries',
  'researchItems',
  'geo',
  'analysis',
  'intel',
];

/**
 * Recursively strips `undefined` properties because Firestore rejects documents
 * containing explicit `undefined` values. Preserves primitives, arrays, and plain objects.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function partitionWorkspaceSlices(
  state: WorkspaceState
): Record<SliceKey, Record<string, unknown>> {
  return {
    meta: stripUndefinedDeep({
      activeCaseId: state.activeCaseId,
      activeCountryId: state.activeCountryId,
      completedGuideSteps: state.completedGuideSteps,
      alerts: state.alerts,
      calendarTasks: state.calendarTasks,
      auditLog: state.auditLog.slice(0, 60),
      clubMembers: (state.clubMembers ?? []).slice(0, 40),
    }),
    cases: stripUndefinedDeep({
      cases: state.cases,
    }),
    countries: stripUndefinedDeep({
      countries: state.countries,
    }),
    researchItems: stripUndefinedDeep({
      researchItems: state.researchItems,
      timelineEvents: state.timelineEvents,
      reportVersions: (state.reportVersions ?? []).slice(0, 30),
    }),
    geo: stripUndefinedDeep({
      pins: state.pins,
      overlays: state.overlays,
      historicalObservations: (state.historicalObservations ?? []).slice(0, 40),
    }),
    analysis: stripUndefinedDeep({
      swotByCountry: state.swotByCountry,
      pestleByCountry: state.pestleByCountry,
      riskDependencies: state.riskDependencies,
      scenarios: state.scenarios,
      frameworkCriteria: state.frameworkCriteria,
      frameworkScores: state.frameworkScores,
      directorateRuns: (state.directorateRuns ?? []).slice(0, 24),
      achMatrices: (state.achMatrices ?? []).slice(0, 20),
      conclusions: (state.conclusions ?? []).slice(0, 24),
      forecastBacktests: (state.forecastBacktests ?? []).slice(0, 40),
      investigations: (state.investigations ?? []).slice(0, 16),
    }),
    intel: stripUndefinedDeep({
      humintSources: state.humintSources,
      osintRecords: (state.osintRecords ?? []).slice(0, 40),
      entities: state.entities,
      links: state.links,
      newsDispatches: state.newsDispatches.slice(0, 40),
    }),
  };
}

export function mergeSlicesIntoWorkspace(
  base: WorkspaceState,
  slices: Partial<Record<SliceKey, Record<string, unknown>>>
): WorkspaceState {
  const next: WorkspaceState = { ...base };

  if (slices.meta) {
    const m = slices.meta;
    if (typeof m.activeCaseId === 'string') next.activeCaseId = m.activeCaseId;
    if (typeof m.activeCountryId === 'string') next.activeCountryId = m.activeCountryId;
    if (Array.isArray(m.completedGuideSteps)) {
      next.completedGuideSteps = m.completedGuideSteps as WorkspaceState['completedGuideSteps'];
    }
    if (Array.isArray(m.alerts)) next.alerts = m.alerts as WorkspaceState['alerts'];
    if (Array.isArray(m.calendarTasks)) {
      next.calendarTasks = m.calendarTasks as WorkspaceState['calendarTasks'];
    }
    if (Array.isArray(m.auditLog)) next.auditLog = m.auditLog as WorkspaceState['auditLog'];
    if (Array.isArray(m.clubMembers)) {
      next.clubMembers = m.clubMembers as WorkspaceState['clubMembers'];
    }
  }

  if (slices.cases && Array.isArray(slices.cases.cases)) {
    next.cases = slices.cases.cases as WorkspaceState['cases'];
  }

  if (slices.countries && Array.isArray(slices.countries.countries)) {
    next.countries = slices.countries.countries as WorkspaceState['countries'];
  }

  if (slices.researchItems) {
    if (Array.isArray(slices.researchItems.researchItems)) {
      next.researchItems = slices.researchItems.researchItems as WorkspaceState['researchItems'];
    }
    if (Array.isArray(slices.researchItems.timelineEvents)) {
      next.timelineEvents = slices.researchItems.timelineEvents as WorkspaceState['timelineEvents'];
    }
    if (Array.isArray(slices.researchItems.reportVersions)) {
      next.reportVersions = slices.researchItems.reportVersions as WorkspaceState['reportVersions'];
    }
  }

  if (slices.geo) {
    if (Array.isArray(slices.geo.pins)) next.pins = slices.geo.pins as WorkspaceState['pins'];
    if (Array.isArray(slices.geo.overlays)) {
      next.overlays = slices.geo.overlays as WorkspaceState['overlays'];
    }
    if (Array.isArray(slices.geo.historicalObservations)) {
      next.historicalObservations = slices.geo.historicalObservations as WorkspaceState['historicalObservations'];
    }
  }

  if (slices.analysis) {
    const a = slices.analysis;
    if (a.swotByCountry && typeof a.swotByCountry === 'object') {
      next.swotByCountry = a.swotByCountry as WorkspaceState['swotByCountry'];
    }
    if (a.pestleByCountry && typeof a.pestleByCountry === 'object') {
      next.pestleByCountry = a.pestleByCountry as WorkspaceState['pestleByCountry'];
    }
    if (Array.isArray(a.riskDependencies)) {
      next.riskDependencies = a.riskDependencies as WorkspaceState['riskDependencies'];
    }
    if (Array.isArray(a.scenarios)) next.scenarios = a.scenarios as WorkspaceState['scenarios'];
    if (Array.isArray(a.frameworkCriteria)) {
      next.frameworkCriteria = a.frameworkCriteria as WorkspaceState['frameworkCriteria'];
    }
    if (Array.isArray(a.frameworkScores)) {
      next.frameworkScores = a.frameworkScores as WorkspaceState['frameworkScores'];
    }
    if (Array.isArray(a.directorateRuns)) {
      next.directorateRuns = a.directorateRuns as WorkspaceState['directorateRuns'];
    }
    if (Array.isArray(a.achMatrices)) {
      next.achMatrices = a.achMatrices as WorkspaceState['achMatrices'];
    }
    if (Array.isArray(a.conclusions)) {
      next.conclusions = a.conclusions as WorkspaceState['conclusions'];
    }
    if (Array.isArray(a.forecastBacktests)) {
      next.forecastBacktests = a.forecastBacktests as WorkspaceState['forecastBacktests'];
    }
    if (Array.isArray(a.investigations)) {
      next.investigations = a.investigations as WorkspaceState['investigations'];
    }
  }

  if (slices.intel) {
    const i = slices.intel;
    if (Array.isArray(i.humintSources)) {
      next.humintSources = i.humintSources as WorkspaceState['humintSources'];
    }
    if (Array.isArray(i.osintRecords)) {
      next.osintRecords = i.osintRecords as WorkspaceState['osintRecords'];
    }
    if (Array.isArray(i.entities)) next.entities = i.entities as WorkspaceState['entities'];
    if (Array.isArray(i.links)) next.links = i.links as WorkspaceState['links'];
    if (Array.isArray(i.newsDispatches)) {
      next.newsDispatches = i.newsDispatches as WorkspaceState['newsDispatches'];
    }
  }

  return next;
}

export function computeSliceDigests(
  slices: Record<SliceKey, Record<string, unknown>>
): Record<SliceKey, string> {
  const digests = {} as Record<SliceKey, string>;
  for (const key of SLICE_KEYS) {
    digests[key] = JSON.stringify(slices[key]);
  }
  return digests;
}
