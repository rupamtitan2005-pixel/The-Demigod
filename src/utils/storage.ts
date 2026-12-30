import type { WorkspaceState } from '../types/intel';
import { INITIAL_WORKSPACE_STATE } from '../data/seedData';

const STORAGE_KEY = 'meridian_desk_workspace_v2';
const LEGACY_STORAGE_KEY = 'meridian_desk_workspace_v1';

export function loadWorkspaceState(): WorkspaceState {
  if (typeof window === 'undefined') {
    return INITIAL_WORKSPACE_STATE;
  }
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return INITIAL_WORKSPACE_STATE;
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (!parsed || !Array.isArray(parsed.cases) || !Array.isArray(parsed.pins)) {
      return INITIAL_WORKSPACE_STATE;
    }
    return {
      ...INITIAL_WORKSPACE_STATE,
      ...parsed,
      countries: Array.isArray(parsed.countries) && parsed.countries.length > 0
        ? parsed.countries
        : INITIAL_WORKSPACE_STATE.countries,
      researchItems: Array.isArray(parsed.researchItems)
        ? parsed.researchItems.map((item) =>
            item.citationAuthor === 'Elena Vance'
              ? { ...item, citationAuthor: 'The Demigod' }
              : item
          )
        : INITIAL_WORKSPACE_STATE.researchItems,
      timelineEvents: Array.isArray(parsed.timelineEvents)
        ? parsed.timelineEvents
        : INITIAL_WORKSPACE_STATE.timelineEvents,
      auditLog: Array.isArray(parsed.auditLog)
        ? parsed.auditLog
        : INITIAL_WORKSPACE_STATE.auditLog,
      alerts: Array.isArray(parsed.alerts)
        ? parsed.alerts
        : INITIAL_WORKSPACE_STATE.alerts,
      calendarTasks: Array.isArray(parsed.calendarTasks)
        ? parsed.calendarTasks
        : INITIAL_WORKSPACE_STATE.calendarTasks,
      swotByCountry: parsed.swotByCountry ?? INITIAL_WORKSPACE_STATE.swotByCountry,
      pestleByCountry: parsed.pestleByCountry ?? INITIAL_WORKSPACE_STATE.pestleByCountry,
      riskDependencies: Array.isArray(parsed.riskDependencies)
        ? parsed.riskDependencies
        : INITIAL_WORKSPACE_STATE.riskDependencies,
      scenarios: Array.isArray(parsed.scenarios)
        ? parsed.scenarios
        : INITIAL_WORKSPACE_STATE.scenarios,
      frameworkCriteria: Array.isArray(parsed.frameworkCriteria)
        ? parsed.frameworkCriteria
        : INITIAL_WORKSPACE_STATE.frameworkCriteria,
      frameworkScores: Array.isArray(parsed.frameworkScores)
        ? parsed.frameworkScores
        : INITIAL_WORKSPACE_STATE.frameworkScores,
      investigations: Array.isArray(parsed.investigations)
        ? parsed.investigations
        : INITIAL_WORKSPACE_STATE.investigations,
      osintRecords: Array.isArray(parsed.osintRecords)
        ? parsed.osintRecords
        : INITIAL_WORKSPACE_STATE.osintRecords,
    };
  } catch {
    return INITIAL_WORKSPACE_STATE;
  }
}

export function saveWorkspaceState(state: WorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota failures silently
  }
}

export function resetWorkspaceState(): WorkspaceState {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
  return INITIAL_WORKSPACE_STATE;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
