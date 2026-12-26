import { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { User } from 'firebase/auth';
import type {
  CaseNote,
  CasePriority,
  CaseStatus,
  CountryParameterKey,
  CountryProfile,
  EntityLink,
  EvidenceClass,
  HumintSource,
  IntelEntity,
  LabTab,
  MapOverlay,
  MapPin,
  NavSection,
  NewsDispatch,
  OsintTab,
  PestleBoard,
  ResearchItem,
  RiskDependencyItem,
  ScenarioModel,
  StatisticalIndicator,
  SwotBoard,
  TimelineEvent,
  WorkspaceState,
} from './types/intel';
import { CURRENT_AGENT_ID, makeEmptyParameters } from './data/seedData';
import {
  downloadTextFile,
  loadWorkspaceState,
  resetWorkspaceState,
  saveWorkspaceState,
} from './utils/storage';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { CountryProfilesView } from './components/CountryProfilesView';
import { ResearchLibraryView } from './components/ResearchLibraryView';
import { AnalysisLabView } from './components/AnalysisLabView';
import { TimelineView } from './components/TimelineView';
import { ReportStudioView } from './components/ReportStudioView';
import { MapWorkspace } from './components/MapWorkspace';
import { LiveNewsView } from './components/LiveNewsView';
import { OsintHumintView } from './components/OsintHumintView';
import { CasesView } from './components/CasesView';
import { AgentGuideView, type WorkspaceAccessRole } from './components/AgentGuideView';
import { NewCaseModal } from './components/NewCaseModal';
import { CommandPalette } from './components/CommandPalette';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AgentChatDrawer } from './components/AgentChatDrawer';
import {
  LiveCommsModal,
  type CommsHubContext,
} from './components/LiveCommsModal';
import {
  CloudAuthControl,
  type CloudSyncStatus,
} from './components/CloudAuthControl';
import {
  computeSliceDigests,
  mergeSlicesIntoWorkspace,
  partitionWorkspaceSlices,
  type SliceKey,
} from './utils/cloudSlices';
import {
  ensureUserProfileAndPii,
  getQuotaUpgradeUrl,
  isQuotaExceededError,
  logCloudAuditEvent,
  pullSlicesFromCloud,
  pushChangedSlicesToCloud,
  signInWithGoogle,
  signOutAnalyst,
  subscribeAuth,
  subscribeToUserSlices,
} from './utils/firebase';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function nowUtcLabel(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function prependAudit(
  state: WorkspaceState,
  action: string,
  target: string,
  detail: string
): WorkspaceState['auditLog'] {
  return [
    {
      id: makeId('aud'),
      timestamp: nowUtcLabel(),
      actorId: CURRENT_AGENT_ID,
      action,
      target,
      detail,
    },
    ...state.auditLog,
  ].slice(0, 100);
}

export default function App() {
  const [state, setState] = useState<WorkspaceState>(() => loadWorkspaceState());
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [osintTab, setOsintTab] = useState<OsintTab>('admiralty');
  const [labTab, setLabTab] = useState<LabTab>('compare');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commsContext, setCommsContext] = useState<CommsHubContext>({
    roomLabel: 'meridian-command',
    initialTab: 'video',
  });
  const [accessRole, setAccessRole] = useState<WorkspaceAccessRole>('Lead Analyst');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('offline');
  const [lastSyncedLabel, setLastSyncedLabel] = useState<string | null>(null);
  const lastDigestsRef = useRef<Partial<Record<SliceKey, string>>>({});
  const knownExistingSlicesRef = useRef<Set<SliceKey>>(new Set());
  const isApplyingRemoteRef = useRef(false);
  const cloudInitializedRef = useRef(false);
  const [toast, setToast] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [mapFocusRequest, setMapFocusRequest] = useState<{
    lat: number;
    lng: number;
    label: string;
    nonce: number;
  } | null>(null);

  // Persist state to localStorage on updates (offline-capable cache)
  useEffect(() => {
    saveWorkspaceState(state);
  }, [state]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = subscribeAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setSyncStatus('offline');
        cloudInitializedRef.current = false;
        lastDigestsRef.current = {};
        knownExistingSlicesRef.current = new Set();
      }
    });
    return unsub;
  }, []);

  // Attach live Firestore sync listener strictly when authReady && user.uid
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !user) return;
    let active = true;
    let unsubSlices: (() => void) | null = null;
    setSyncStatus('syncing');

    void (async () => {
      try {
        await ensureUserProfileAndPii(user);
        if (!active) return;

        unsubSlices = subscribeToUserSlices(
          uid,
          (remoteSlices) => {
            if (!active) return;
            const keys = Object.keys(remoteSlices) as SliceKey[];
            keys.forEach((k) => knownExistingSlicesRef.current.add(k));
            if (keys.length === 0) {
              cloudInitializedRef.current = true;
              setSyncStatus('synced');
              setLastSyncedLabel(nowUtcLabel().slice(11, 16) + 'Z');
              return;
            }
            const nextDigests = { ...lastDigestsRef.current };
            let hasDiff = false;
            for (const key of keys) {
              const serialized = JSON.stringify(remoteSlices[key]);
              if (nextDigests[key] !== serialized) {
                nextDigests[key] = serialized;
                hasDiff = true;
              }
            }
            lastDigestsRef.current = nextDigests;
            cloudInitializedRef.current = true;
            if (hasDiff) {
              isApplyingRemoteRef.current = true;
              setState((prev) => mergeSlicesIntoWorkspace(prev, remoteSlices));
              window.setTimeout(() => {
                isApplyingRemoteRef.current = false;
              }, 100);
            }
            setSyncStatus('synced');
            setLastSyncedLabel(nowUtcLabel().slice(11, 16) + 'Z');
          },
          (err) => {
            if (!active) return;
            setSyncStatus('error');
            if (isQuotaExceededError(err)) {
              notify(`Cloud quota exceeded. Upgrade link: ${getQuotaUpgradeUrl()}`);
            }
          }
        );
      } catch (err) {
        if (!active) return;
        setSyncStatus('error');
        if (isQuotaExceededError(err)) {
          notify(`Cloud quota exceeded. Upgrade link: ${getQuotaUpgradeUrl()}`);
        }
      }
    })();

    return () => {
      active = false;
      if (unsubSlices) unsubSlices();
    };
  }, [authReady, uid, user]);

  // Debounced changed-slice cloud push (>= 2s), skipping mount & snapshot writes
  useEffect(() => {
    if (!authReady || !uid || !cloudInitializedRef.current) return;
    if (isApplyingRemoteRef.current) return;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const preview = partitionWorkspaceSlices(state);
          const nextDigests = computeSliceDigests(preview);
          const anyChanged = (Object.keys(nextDigests) as SliceKey[]).some(
            (k) => lastDigestsRef.current[k] !== nextDigests[k]
          );
          if (!anyChanged) return;
          setSyncStatus('syncing');
          const res = await pushChangedSlicesToCloud(
            uid,
            state,
            lastDigestsRef.current,
            knownExistingSlicesRef.current,
            false
          );
          lastDigestsRef.current = res.digests;
          setSyncStatus('synced');
          setLastSyncedLabel(nowUtcLabel().slice(11, 16) + 'Z');
        } catch (err) {
          setSyncStatus('error');
          if (isQuotaExceededError(err)) {
            notify('Daily cloud write quota exceeded. Local offline cache remains active.');
          }
        }
      })();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [authReady, uid, state]);

  // Listen for Google Maps Platform quota/auth events
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut for Command Search Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const activeCase =
    state.cases.find((c) => c.id === state.activeCaseId) ?? state.cases[0];

  const handleNavigate = (
    section: NavSection,
    opts?: { osintTab?: OsintTab; labTab?: LabTab }
  ) => {
    setActiveSection(section);
    if (opts?.osintTab) setOsintTab(opts.osintTab);
    if (opts?.labTab) setLabTab(opts.labTab);
  };

  const handleJumpToMap = (lat: number, lng: number, label: string) => {
    setMapFocusRequest({ lat, lng, label, nonce: Date.now() });
    setActiveSection('maps');
    notify(`Centered Satellite Atlas on ${label}.`);
  };

  const handleOpenComms = (ctx: CommsHubContext) => {
    setCommsContext(ctx);
    handleNavigate(ctx.initialTab === 'translate' ? 'translate' : 'video');
  };

  const handleCreateCase = (
    title: string,
    region: string,
    priority: CasePriority,
    summary: string
  ) => {
    const nextNum = 23 + state.cases.length;
    const id = makeId('case');
    const code = `MD-2026-0${nextNum}`;
    setState((prev) => ({
      ...prev,
      activeCaseId: id,
      auditLog: prependAudit(prev, 'Created Case', code, title),
      cases: [
        {
          id,
          code,
          title,
          region,
          status: 'Active',
          priority,
          leadId: CURRENT_AGENT_ID,
          summary,
          updatedAt: nowUtcLabel(),
          notes: [],
        },
        ...prev.cases,
      ],
    }));
    setActiveSection('cases');
    notify(`Created case ${code}: ${title}`);
  };

  const handleUpdateCaseStatus = (caseId: string, status: CaseStatus) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId ? { ...c, status, updatedAt: nowUtcLabel() } : c
      ),
    }));
  };

  const handleAddCaseNote = (
    caseId: string,
    category: CaseNote['category'],
    text: string
  ) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId
          ? {
              ...c,
              updatedAt: nowUtcLabel(),
              notes: [
                {
                  id: makeId('note'),
                  authorId: CURRENT_AGENT_ID,
                  timestamp: nowUtcLabel(),
                  category,
                  text,
                },
                ...c.notes,
              ],
            }
          : c
      ),
    }));
  };

  const handleDeleteCaseNote = (caseId: string, noteId: string) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId
          ? {
              ...c,
              updatedAt: nowUtcLabel(),
              notes: c.notes.filter((n) => n.id !== noteId),
            }
          : c
      ),
    }));
  };

  const handleDeleteCase = (caseId: string) => {
    setState((prev) => {
      const removed = prev.cases.find((c) => c.id === caseId);
      const remaining = prev.cases.filter((c) => c.id !== caseId);
      return {
        ...prev,
        auditLog: removed
          ? prependAudit(prev, 'Deleted Case', removed.code, removed.title)
          : prev.auditLog,
        cases: remaining,
        activeCaseId:
          prev.activeCaseId === caseId ? (remaining[0]?.id ?? '') : prev.activeCaseId,
      };
    });
  };

  // Country Profiles handlers
  const handleAddCountry = (data: {
    name: string;
    isoCode: string;
    region: string;
    capital: string;
    lat: number;
    lng: number;
    overview: string;
  }) => {
    const id = makeId('ctry');
    const newProfile: CountryProfile = {
      id,
      ...data,
      watched: true,
      researchStatus: 'Active',
      confidenceRating: 'Low',
      analystAssessment: 'Pending multi-source dossier baseline.',
      updatedAt: nowUtcLabel(),
      indicators: [],
      parameters: makeEmptyParameters(),
    };
    setState((prev) => ({
      ...prev,
      activeCountryId: id,
      auditLog: prependAudit(prev, 'Added Country', data.name, `Created 15-parameter profile (${data.isoCode}).`),
      countries: [newProfile, ...prev.countries],
    }));
  };

  const handleUpdateCountry = (id: string, patch: Partial<CountryProfile>) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: nowUtcLabel() } : c
      ),
    }));
  };

  const handleDeleteCountry = (countryId: string) => {
    setState((prev) => {
      const removed = prev.countries.find((c) => c.id === countryId);
      const remaining = prev.countries.filter((c) => c.id !== countryId);
      const nextSwot = { ...prev.swotByCountry };
      delete nextSwot[countryId];
      const nextPestle = { ...prev.pestleByCountry };
      delete nextPestle[countryId];
      return {
        ...prev,
        auditLog: removed
          ? prependAudit(prev, 'Deleted Country', removed.name, `Removed profile (${removed.isoCode}).`)
          : prev.auditLog,
        countries: remaining,
        activeCountryId:
          prev.activeCountryId === countryId ? (remaining[0]?.id ?? '') : prev.activeCountryId,
        swotByCountry: nextSwot,
        pestleByCountry: nextPestle,
        frameworkScores: prev.frameworkScores.filter((r) => r.countryId !== countryId),
        riskDependencies: prev.riskDependencies.filter((r) => r.countryId !== countryId),
      };
    });
  };

  const handleUpdateParameter = (
    countryId: string,
    key: CountryParameterKey,
    patch: { notes?: string; evidenceClass?: EvidenceClass; sources?: string }
  ) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === countryId
          ? {
              ...c,
              updatedAt: nowUtcLabel(),
              parameters: {
                ...c.parameters,
                [key]: { ...c.parameters[key], ...patch },
              },
            }
          : c
      ),
    }));
  };

  const handleAddIndicator = (countryId: string, ind: Omit<StatisticalIndicator, 'id'>) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === countryId
          ? {
              ...c,
              updatedAt: nowUtcLabel(),
              indicators: [...c.indicators, { ...ind, id: makeId('ind') }],
            }
          : c
      ),
    }));
  };

  const handleMergeLiveIndicators = (
    countryId: string,
    inds: Array<Omit<StatisticalIndicator, 'id'>>
  ) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(
        prev,
        'Synced Live Data',
        prev.countries.find((c) => c.id === countryId)?.name ?? countryId,
        `Fetched ${inds.length} World Bank Open Data indicators.`
      ),
      countries: prev.countries.map((c) => {
        if (c.id !== countryId) return c;
        const incomingLabels = new Set(inds.map((i) => i.label));
        const kept = c.indicators.filter((existing) => !incomingLabels.has(existing.label));
        const added = inds.map((i, idx) => ({ ...i, id: makeId(`wb-${idx}`) }));
        return {
          ...c,
          updatedAt: nowUtcLabel(),
          indicators: [...added, ...kept],
        };
      }),
    }));
  };

  const handleDeleteIndicator = (countryId: string, indId: string) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === countryId
          ? {
              ...c,
              indicators: c.indicators.filter((i) => i.id !== indId),
            }
          : c
      ),
    }));
  };

  // Research Library handlers
  const handleAddResearchItem = (
    item: Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const now = nowUtcLabel();
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Saved Research', item.title, `${item.itemType} · ${item.evidenceClass}`),
      researchItems: [
        { ...item, id: makeId('res'), createdAt: now, updatedAt: now },
        ...prev.researchItems,
      ],
    }));
  };

  const handleDeleteResearchItem = (id: string) => {
    setState((prev) => ({
      ...prev,
      researchItems: prev.researchItems.filter((r) => r.id !== id),
    }));
  };

  // Timeline handlers
  const handleAddTimelineEvent = (ev: Omit<TimelineEvent, 'id'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Logged Event', ev.title, `${ev.date} · ${ev.category}`),
      timelineEvents: [{ ...ev, id: makeId('tl') }, ...prev.timelineEvents],
    }));
  };

  const handleDeleteTimelineEvent = (id: string) => {
    setState((prev) => ({
      ...prev,
      timelineEvents: prev.timelineEvents.filter((t) => t.id !== id),
    }));
  };

  // Alerts & Calendar Tasks
  const handleAckAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === alertId ? { ...a, acknowledged: !a.acknowledged } : a
      ),
    }));
  };

  const handleDeleteAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((a) => a.id !== alertId),
    }));
    notify('Alert removed.');
  };

  const handleToggleTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      calendarTasks: prev.calendarTasks.map((t) =>
        t.id === taskId ? { ...t, completed: !t.completed } : t
      ),
    }));
  };

  const handleAddTask = (title: string, dueDate: string) => {
    setState((prev) => ({
      ...prev,
      calendarTasks: [
        {
          id: makeId('tsk'),
          title,
          dueDate,
          ownerId: CURRENT_AGENT_ID,
          completed: false,
        },
        ...prev.calendarTasks,
      ],
    }));
  };

  const handleDeleteTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      calendarTasks: prev.calendarTasks.filter((t) => t.id !== taskId),
    }));
    notify('Task deleted.');
  };

  // Analysis Lab handlers
  const handleUpdateSwot = (countryId: string, board: SwotBoard) => {
    setState((prev) => ({
      ...prev,
      swotByCountry: { ...prev.swotByCountry, [countryId]: board },
    }));
  };

  const handleUpdatePestle = (countryId: string, board: PestleBoard) => {
    setState((prev) => ({
      ...prev,
      pestleByCountry: { ...prev.pestleByCountry, [countryId]: board },
    }));
  };

  const handleAddRisk = (item: Omit<RiskDependencyItem, 'id'>) => {
    setState((prev) => ({
      ...prev,
      riskDependencies: [{ ...item, id: makeId('rk') }, ...prev.riskDependencies],
    }));
  };

  const handleDeleteRisk = (id: string) => {
    setState((prev) => ({
      ...prev,
      riskDependencies: prev.riskDependencies.filter((r) => r.id !== id),
    }));
  };

  const handleAddScenario = (item: Omit<ScenarioModel, 'id'>) => {
    setState((prev) => ({
      ...prev,
      scenarios: [{ ...item, id: makeId('scn') }, ...prev.scenarios],
    }));
  };

  const handleDeleteScenario = (id: string) => {
    setState((prev) => ({
      ...prev,
      scenarios: prev.scenarios.filter((s) => s.id !== id),
    }));
  };

  const handleUpdateCriterionWeight = (id: string, weight: number) => {
    setState((prev) => ({
      ...prev,
      frameworkCriteria: prev.frameworkCriteria.map((c) =>
        c.id === id ? { ...c, weight } : c
      ),
    }));
  };

  const handleUpdateFrameworkScore = (
    countryId: string,
    criterionId: string,
    score: number
  ) => {
    setState((prev) => {
      const exists = prev.frameworkScores.some((r) => r.countryId === countryId);
      const updated = exists
        ? prev.frameworkScores.map((r) =>
            r.countryId === countryId
              ? { ...r, scores: { ...r.scores, [criterionId]: score } }
              : r
          )
        : [
            ...prev.frameworkScores,
            { countryId, scores: { [criterionId]: score } },
          ];
      return { ...prev, frameworkScores: updated };
    });
  };

  const handleAddCriterion = (label: string, weight: number) => {
    setState((prev) => ({
      ...prev,
      frameworkCriteria: [
        ...prev.frameworkCriteria,
        { id: makeId('crit'), label, weight },
      ],
    }));
  };

  const handleDeleteCriterion = (criterionId: string) => {
    setState((prev) => ({
      ...prev,
      frameworkCriteria: prev.frameworkCriteria.filter((c) => c.id !== criterionId),
      frameworkScores: prev.frameworkScores.map((row) => {
        const nextScores = { ...row.scores };
        delete nextScores[criterionId];
        return { ...row, scores: nextScores };
      }),
    }));
    notify('Removed scoring criterion.');
  };

  // Map handlers
  const handleAddPin = (pin: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Added Pin', pin.title, `${pin.category} (${pin.lat.toFixed(3)}, ${pin.lng.toFixed(3)})`),
      pins: [
        {
          ...pin,
          id: makeId('pin'),
          capturedAt: nowUtcLabel(),
          addedById: CURRENT_AGENT_ID,
        },
        ...prev.pins,
      ],
    }));
  };

  const handleDeletePin = (pinId: string) => {
    setState((prev) => ({
      ...prev,
      pins: prev.pins.filter((p) => p.id !== pinId),
    }));
  };

  const handleAddOverlay = (overlay: Omit<MapOverlay, 'id'>) => {
    setState((prev) => ({
      ...prev,
      overlays: [{ ...overlay, id: makeId('ov') }, ...prev.overlays],
    }));
  };

  const handleDeleteOverlay = (overlayId: string) => {
    setState((prev) => ({
      ...prev,
      overlays: prev.overlays.filter((o) => o.id !== overlayId),
    }));
  };

  const handleAddSource = (src: Omit<HumintSource, 'id' | 'handlerId'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Logged HUMINT', src.codename, `Admiralty ${src.reliability}${src.credibility}`),
      humintSources: [
        { ...src, id: makeId('src'), handlerId: CURRENT_AGENT_ID },
        ...prev.humintSources,
      ],
    }));
  };

  const handleDeleteSource = (id: string) => {
    setState((prev) => ({
      ...prev,
      humintSources: prev.humintSources.filter((s) => s.id !== id),
    }));
  };

  const handleAddEntity = (entity: Omit<IntelEntity, 'id'>) => {
    setState((prev) => ({
      ...prev,
      entities: [...prev.entities, { ...entity, id: makeId('ent') }],
    }));
  };

  const handleDeleteEntity = (id: string) => {
    setState((prev) => ({
      ...prev,
      entities: prev.entities.filter((e) => e.id !== id),
      links: prev.links.filter((l) => l.fromId !== id && l.toId !== id),
    }));
  };

  const handleAddLink = (link: Omit<EntityLink, 'id'>) => {
    setState((prev) => ({
      ...prev,
      links: [...prev.links, { ...link, id: makeId('lnk') }],
    }));
  };

  const handleDeleteLink = (id: string) => {
    setState((prev) => ({
      ...prev,
      links: prev.links.filter((l) => l.id !== id),
    }));
  };

  const handleSaveDispatch = (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => {
    setState((prev) => ({
      ...prev,
      newsDispatches: [
        { ...dispatch, id: makeId('news'), savedById: CURRENT_AGENT_ID },
        ...prev.newsDispatches,
      ],
    }));
  };

  const handleDeleteDispatch = (id: string) => {
    setState((prev) => ({
      ...prev,
      newsDispatches: prev.newsDispatches.filter((d) => d.id !== id),
    }));
  };

  const handleToggleGuideStep = (stepId: string) => {
    setState((prev) => {
      const exists = prev.completedGuideSteps.includes(stepId);
      return {
        ...prev,
        completedGuideSteps: exists
          ? prev.completedGuideSteps.filter((id) => id !== stepId)
          : [...prev.completedGuideSteps, stepId],
      };
    });
  };

  const handleExportBackup = () => {
    downloadTextFile(
      `meridian-desk-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(state, null, 2),
      'application/json;charset=utf-8'
    );
    notify('Downloaded full workspace backup (.json).');
  };

  const handleImportBackup = (rawJson: string) => {
    try {
      const parsed = JSON.parse(rawJson) as Partial<WorkspaceState>;
      if (!parsed || !Array.isArray(parsed.cases) || !Array.isArray(parsed.countries)) {
        notify('Invalid backup file: missing required workspace arrays.');
        return;
      }
      setState((prev) => ({
        ...prev,
        ...parsed,
        auditLog: prependAudit(prev, 'Restored Backup', 'Workspace', 'Imported JSON backup archive.'),
      }));
      notify('Workspace restored from backup.');
    } catch {
      notify('Could not parse backup JSON file.');
    }
  };

  const handleResetWorkspace = () => {
    const fresh = resetWorkspaceState();
    setState(fresh);
    notify('Workspace reset to default sample dossiers and cases.');
  };

  return (
    <div className="print-shell h-screen flex flex-col overflow-hidden bg-[#F6F7F8]">
      {quotaExceeded && (
        <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="print-shell flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          activeSection={activeSection}
          activeOsintTab={osintTab}
          activeLabTab={labTab}
          onSelect={handleNavigate}
          activeCaseCount={state.cases.filter((c) => c.status !== 'Archived').length}
          countryCount={state.countries.length}
          pinCount={state.pins.length}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="print-shell flex-1 flex flex-col min-w-0 overflow-hidden bg-[#F3F5F8]">
          <TopBar
            activeSection={activeSection}
            activeOsintTab={osintTab}
            activeLabTab={labTab}
            activeCase={activeCase}
            cloudControl={
              <CloudAuthControl
                user={user}
                authReady={authReady}
                syncStatus={syncStatus}
                lastSyncedLabel={lastSyncedLabel}
                onSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithGoogle();
                      notify(`Signed in as ${signedUser.displayName || signedUser.email}. Cloud sync active.`);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Google Sign-In cancelled or blocked.');
                    }
                  })();
                }}
                onSignOut={() => {
                  void (async () => {
                    await signOutAnalyst();
                    notify('Signed out. Offline local cache remains available.');
                  })();
                }}
                onPushNow={() => {
                  if (!uid) return;
                  void (async () => {
                    setSyncStatus('syncing');
                    try {
                      const res = await pushChangedSlicesToCloud(
                        uid,
                        state,
                        lastDigestsRef.current,
                        knownExistingSlicesRef.current,
                        true
                      );
                      lastDigestsRef.current = res.digests;
                      await logCloudAuditEvent(
                        uid,
                        'CLOUD_SYNC_PUSH',
                        'Workspace',
                        `Synced ${res.writtenCount} workspace slice(s) to cloud.`
                      );
                      setSyncStatus('synced');
                      setLastSyncedLabel(nowUtcLabel().slice(11, 16) + 'Z');
                      notify(`Saved ${res.writtenCount} workspace slice(s) to cloud.`);
                    } catch (err) {
                      setSyncStatus('error');
                      notify(err instanceof Error ? err.message : 'Cloud save failed.');
                    }
                  })();
                }}
                onPullNow={() => {
                  if (!uid) return;
                  void (async () => {
                    setSyncStatus('syncing');
                    try {
                      const remote = await pullSlicesFromCloud(uid);
                      const count = Object.keys(remote).length;
                      if (count > 0) {
                        isApplyingRemoteRef.current = true;
                        setState((prev) => mergeSlicesIntoWorkspace(prev, remote));
                        window.setTimeout(() => {
                          isApplyingRemoteRef.current = false;
                        }, 100);
                        notify(`Pulled ${count} workspace slice(s) from cloud.`);
                      } else {
                        notify('No cloud snapshot found yet. Use Save Cloud to upload this workspace.');
                      }
                      setSyncStatus('synced');
                      setLastSyncedLabel(nowUtcLabel().slice(11, 16) + 'Z');
                    } catch (err) {
                      setSyncStatus('error');
                      notify(err instanceof Error ? err.message : 'Cloud pull failed.');
                    }
                  })();
                }}
              />
            }
            onOpenMobile={() => setMobileMenuOpen(true)}
            onNewCase={() => {
              if (accessRole === 'Viewer') {
                notify('Viewer role is read-only. Switch to Analyst or Lead Analyst in Field Guide.');
                return;
              }
              setNewCaseOpen(true);
            }}
            onOpenSearch={() => setCommandPaletteOpen(true)}
            onGoToSection={(sec) => handleNavigate(sec)}
          />

          <main className="flex-1 min-h-0 overflow-y-auto desk-scroll">
            {activeSection === 'overview' && (
              <OverviewView
                state={state}
                onNavigate={handleNavigate}
                onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
                onSelectCountry={(id) => setState((prev) => ({ ...prev, activeCountryId: id }))}
                onJumpToMap={handleJumpToMap}
                onOpenSearch={() => setCommandPaletteOpen(true)}
                onAckAlert={handleAckAlert}
                onDeleteAlert={handleDeleteAlert}
                onToggleTask={handleToggleTask}
                onAddTask={handleAddTask}
                onDeleteTask={handleDeleteTask}
              />
            )}

            {activeSection === 'countries' && (
              <CountryProfilesView
                countries={state.countries}
                activeCountryId={state.activeCountryId}
                timelineEvents={state.timelineEvents}
                riskDependencies={state.riskDependencies}
                onSelectCountry={(id) => setState((prev) => ({ ...prev, activeCountryId: id }))}
                onAddCountry={handleAddCountry}
                onUpdateCountry={handleUpdateCountry}
                onUpdateParameter={handleUpdateParameter}
                onAddIndicator={handleAddIndicator}
                onMergeLiveIndicators={handleMergeLiveIndicators}
                onDeleteIndicator={handleDeleteIndicator}
                onDeleteCountry={handleDeleteCountry}
                onJumpToMap={handleJumpToMap}
                onOpenComms={handleOpenComms}
                onNotify={notify}
              />
            )}

            {activeSection === 'library' && (
              <ResearchLibraryView
                items={state.researchItems}
                countries={state.countries}
                cases={state.cases}
                auditLog={state.auditLog}
                onAddItem={handleAddResearchItem}
                onDeleteItem={handleDeleteResearchItem}
                onNotify={notify}
              />
            )}

            {activeSection === 'maps' && (
              <APIProvider apiKey={MAPS_API_KEY} language="en" region="US">
                <MapWorkspace
                  cases={state.cases}
                  countries={state.countries}
                  activeCaseId={activeCase?.id ?? ''}
                  pins={state.pins}
                  overlays={state.overlays}
                  apiKeyAvailable={Boolean(MAPS_API_KEY)}
                  focusRequest={mapFocusRequest}
                  onAddPin={handleAddPin}
                  onDeletePin={handleDeletePin}
                  onAddOverlay={handleAddOverlay}
                  onDeleteOverlay={handleDeleteOverlay}
                  onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
                  onOpenComms={handleOpenComms}
                  onNotify={notify}
                />
              </APIProvider>
            )}

            {activeSection === 'analysis' && (
              <AnalysisLabView
                activeTab={labTab}
                onTabChange={setLabTab}
                countries={state.countries}
                swotByCountry={state.swotByCountry}
                pestleByCountry={state.pestleByCountry}
                riskDependencies={state.riskDependencies}
                scenarios={state.scenarios}
                frameworkCriteria={state.frameworkCriteria}
                frameworkScores={state.frameworkScores}
                onUpdateSwot={handleUpdateSwot}
                onUpdatePestle={handleUpdatePestle}
                onAddRisk={handleAddRisk}
                onDeleteRisk={handleDeleteRisk}
                onAddScenario={handleAddScenario}
                onDeleteScenario={handleDeleteScenario}
                onUpdateCriterionWeight={handleUpdateCriterionWeight}
                onUpdateFrameworkScore={handleUpdateFrameworkScore}
                onAddCriterion={handleAddCriterion}
                onDeleteCriterion={handleDeleteCriterion}
                onNotify={notify}
              />
            )}

            {activeSection === 'timeline' && (
              <TimelineView
                events={state.timelineEvents}
                countries={state.countries}
                onAddEvent={handleAddTimelineEvent}
                onDeleteEvent={handleDeleteTimelineEvent}
                onNotify={notify}
              />
            )}

            {activeSection === 'reports' && (
              <ReportStudioView
                state={state}
                onOpenComms={handleOpenComms}
                onNotify={notify}
              />
            )}

            {activeSection === 'news' && (
              <LiveNewsView
                cases={state.cases}
                activeCaseId={activeCase?.id ?? ''}
                dispatches={state.newsDispatches}
                onSaveDispatch={handleSaveDispatch}
                onDeleteDispatch={handleDeleteDispatch}
                onOpenComms={handleOpenComms}
                onNotify={notify}
              />
            )}

            {activeSection === 'osint' && (
              <OsintHumintView
                activeTab={osintTab}
                onTabChange={setOsintTab}
                cases={state.cases}
                activeCaseId={activeCase?.id ?? ''}
                pins={state.pins}
                sources={state.humintSources}
                entities={state.entities}
                links={state.links}
                onAddSource={handleAddSource}
                onDeleteSource={handleDeleteSource}
                onAddEntity={handleAddEntity}
                onDeleteEntity={handleDeleteEntity}
                onAddLink={handleAddLink}
                onDeleteLink={handleDeleteLink}
                onSaveAnalysisToCase={(caseId, text) =>
                  handleAddCaseNote(caseId, 'OSINT Find', text)
                }
                onOpenComms={handleOpenComms}
                onNotify={notify}
              />
            )}

            {activeSection === 'cases' && (
              <CasesView
                cases={state.cases}
                activeCaseId={activeCase?.id ?? ''}
                pins={state.pins}
                humintSources={state.humintSources}
                dispatches={state.newsDispatches}
                onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
                onUpdateStatus={handleUpdateCaseStatus}
                onAddNote={handleAddCaseNote}
                onDeleteNote={handleDeleteCaseNote}
                onDeleteCase={handleDeleteCase}
                onOpenNewCase={() => setNewCaseOpen(true)}
                onGoToMaps={() => handleNavigate('maps')}
                onOpenComms={handleOpenComms}
                onNotify={notify}
              />
            )}

            {activeSection === 'chat' && (
              <AgentChatDrawer
                open
                embedded
                user={user}
                activeCaseCode={activeCase?.code}
                onClose={() => handleNavigate('overview')}
                onNotify={notify}
              />
            )}

            {activeSection === 'video' && (
              <LiveCommsModal
                open
                embedded
                fixedMode="video"
                context={{
                  ...commsContext,
                  roomLabel: commsContext.roomLabel || activeCase?.code || 'meridian-command',
                  initialTab: 'video',
                }}
                onClose={() => handleNavigate('overview')}
                onNotify={notify}
              />
            )}

            {activeSection === 'translate' && (
              <LiveCommsModal
                open
                embedded
                fixedMode="translate"
                context={{
                  ...commsContext,
                  roomLabel: commsContext.roomLabel || activeCase?.code || 'meridian-command',
                  initialTab: 'translate',
                }}
                onClose={() => handleNavigate('overview')}
                onNotify={notify}
              />
            )}

            {activeSection === 'guide' && (
              <AgentGuideView
                completedSteps={state.completedGuideSteps}
                workspaceState={state}
                accessRole={accessRole}
                onChangeAccessRole={(role) => {
                  setAccessRole(role);
                  notify(`Switched workspace access mode to ${role}.`);
                }}
                onToggleStep={handleToggleGuideStep}
                onNavigate={handleNavigate}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onResetWorkspace={handleResetWorkspace}
                onNotify={notify}
              />
            )}
          </main>
        </div>
      </div>

      <NewCaseModal
        open={newCaseOpen}
        onClose={() => setNewCaseOpen(false)}
        onCreate={handleCreateCase}
      />

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        state={state}
        onNavigate={handleNavigate}
        onSelectCountry={(id) => setState((prev) => ({ ...prev, activeCountryId: id }))}
        onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
        onJumpToMap={handleJumpToMap}
      />

      <OfflineIndicator />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-4 right-4 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
