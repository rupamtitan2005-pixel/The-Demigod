import { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { User } from 'firebase/auth';
import { Mail, ShieldCheck, X } from 'lucide-react';
import type {
  AchMatrix,
  CaseNote,
  CasePriority,
  CaseStatus,
  CausalEdge,
  CausalNode,
  ClubActivityEntry,
  ClubMemberRecord,
  CountryParameterKey,
  CountryProfile,
  DirectorateRunRecord,
  EntityLink,
  EvidenceClass,
  EvidenceConclusion,
  ForecastBacktestOutcome,
  ForecastBacktestRecord,
  HistoricalObservation,
  HumintSource,
  IndicatorAlert,
  IntelEntity,
  IntelligenceInvestigation,
  InvestigationIndicator,
  LabTab,
  MapOverlay,
  MapPin,
  NavSection,
  NewsDispatch,
  NormalizedEvidenceItem,
  OsintTab,
  PestleBoard,
  ReportReviewStatus,
  ReportVersionRecord,
  ResearchItem,
  RiskDependencyItem,
  ScenarioModel,
  StatisticalIndicator,
  SwotBoard,
  TimelineEvent,
  WarningStatus,
  WorkspaceState,
} from './types/intel';
import { CURRENT_AGENT_ID, makeEmptyParameters } from './data/seedData';
import {
  harvestWorkspaceEvidence,
  normalizeHumintToEvidence,
  normalizeNewsToEvidence,
  normalizeResearchToEvidence,
} from './utils/analysisEngine';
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
import { ReportStudioView, type ReportType } from './components/ReportStudioView';
import { MapWorkspace } from './components/MapWorkspace';
import { GodsEyeView } from './components/GodsEyeView';
import { LiveNewsView } from './components/LiveNewsView';
import { OsintHumintView } from './components/OsintHumintView';
import { CasesView } from './components/CasesView';
import { AgentGuideView, type WorkspaceAccessRole } from './components/AgentGuideView';
import { NewCaseModal } from './components/NewCaseModal';
import { CommandPalette } from './components/CommandPalette';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AgentChatDrawer } from './components/AgentChatDrawer';
import { ApprovalCenterView } from './components/ApprovalCenterView';
import { UsersOwnerClubView } from './components/UsersOwnerClubView';
import { EarlyWarningView } from './components/EarlyWarningView';
import { AiDirectorateView } from './components/AiDirectorateView';
import { IntelsHubView } from './components/IntelsHubView';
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
  cleanupStaleChatsAndCallRecords,
  decideChangeRequest,
  deleteChangeRequest,
  deleteCloudClubMember,
  ensureClubMemberProfile,
  ensureUserProfileAndPii,
  getQuotaUpgradeUrl,
  isQuotaExceededError,
  logClubActivity,
  logCloudAuditEvent,
  pullSlicesFromCloud,
  pushChangedSlicesToCloud,
  signInWithGoogle,
  signInWithApple,
  signOutAnalyst,
  submitChangeRequest,
  subscribeAuth,
  subscribeToChangeRequests,
  subscribeToClubActivities,
  subscribeToClubMembers,
  subscribeToUserSlices,
  updateCloudClubMember,
} from './utils/firebase';
import { makeInitials } from './utils/club';
import {
  buildOwnerMailtoUrl,
  isOwnerUser,
  OWNER_DISPLAY_NAME,
  OWNER_EMAIL,
  parseRequestPayload,
  type ChangeRequestDraft,
  type ChangeRequestRecord,
} from './utils/governance';
import { nowIstClock, nowIstDate, nowIstLabel } from './utils/time';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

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
      timestamp: nowIstLabel(),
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
  const [labTab, setLabTab] = useState<LabTab>('engine');
  const [selectedInvestigationId, setSelectedInvestigationId] = useState<string>(
    () => loadWorkspaceState().investigations?.[0]?.id ?? 'inv-rotterdam-coldchain'
  );
  const [reportFocusRequest, setReportFocusRequest] = useState<{
    reportType?: ReportType;
    investigationId?: string;
    nonce: number;
  } | null>(null);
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
  const [changeRequests, setChangeRequests] = useState<ChangeRequestRecord[]>([]);
  const [cloudMembers, setCloudMembers] = useState<ClubMemberRecord[]>([]);
  const [cloudActivities, setCloudActivities] = useState<ClubActivityEntry[]>([]);
  const [submittedBanner, setSubmittedBanner] = useState<{
    actionType: 'add' | 'edit' | 'delete';
    entityType: string;
    targetLabel: string;
    summary: string;
  } | null>(null);
  const seenPendingIdsRef = useRef<Set<string>>(new Set());
  const approvalsBootstrappedRef = useRef(false);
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

  // Honor shared native WebRTC call room invite links (?callRoom=...&callMode=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const callRoom = params.get('callRoom')?.trim();
    if (callRoom) {
      const callMode = params.get('callMode') === 'call' ? 'call' : 'video';
      setCommsContext({
        roomLabel: callRoom,
        initialTab: callMode,
      });
      setActiveSection('video');
    }
  }, []);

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
        void cleanupStaleChatsAndCallRecords(user).catch(() => {
          // Automatic 5-day retention maintenance
        });
        if (user.emailVerified) {
          void ensureClubMemberProfile(user).catch(() => {
            // Keep workspace sync running even if optional club profile write fails
          });
        }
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
              setLastSyncedLabel(nowIstClock(false));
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
            setLastSyncedLabel(nowIstClock(false));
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
          setLastSyncedLabel(nowIstClock(false));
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

  // Real-time owner approval queue listener
  const isOwner = isOwnerUser(user);
  const pendingApprovalCount = changeRequests.filter((r) => r.status === 'pending').length;

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setChangeRequests([]);
      seenPendingIdsRef.current = new Set();
      approvalsBootstrappedRef.current = false;
      return;
    }
    const unsub = subscribeToChangeRequests(
      user,
      (items) => {
        if (isOwnerUser(user)) {
          const pendingItems = items.filter((r) => r.status === 'pending');
          if (approvalsBootstrappedRef.current) {
            const fresh = pendingItems.find((r) => !seenPendingIdsRef.current.has(r.id));
            if (fresh) {
              setToast(
                `Approval requested by ${fresh.requesterName}: ${fresh.actionType.toUpperCase()} ${fresh.entityType} (${fresh.targetLabel}).`
              );
            }
          }
          seenPendingIdsRef.current = new Set(pendingItems.map((r) => r.id));
          approvalsBootstrappedRef.current = true;
        }
        setChangeRequests(items);
      },
      () => {
        // Keep UI usable even if permissions listener encounters transient error
      }
    );
    return unsub;
  }, [authReady, uid, user]);

  // Real-time Users & Owner Club directory and activity feed listeners
  const emailVerified = Boolean(user?.emailVerified);
  useEffect(() => {
    if (!authReady || !user || !emailVerified) {
      setCloudMembers([]);
      setCloudActivities([]);
      return;
    }
    const unsubMembers = subscribeToClubMembers(
      (members) => setCloudMembers(members),
      () => {
        // Fallback to local workspace roster cleanly
      }
    );
    const unsubActivities = subscribeToClubActivities(
      (acts) => setCloudActivities(acts),
      () => {
        // Fallback to workspace audit log cleanly
      }
    );
    return () => {
      unsubMembers();
      unsubActivities();
    };
  }, [authReady, uid, user, emailVerified]);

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

  const recordClubActivity = useCallback(
    (actionType: string, target: string, detail: string, section: string) => {
      if (!authReady || !user || !user.emailVerified) return;
      void logClubActivity(user, { actionType, target, detail, section }).catch(() => {
        // Non-blocking activity logging
      });
    },
    [authReady, user]
  );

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

  const runOrRequest = (draft: ChangeRequestDraft, execute: () => void) => {
    if (isOwnerUser(user)) {
      execute();
      return;
    }
    if (!user || !user.emailVerified) {
      notify(
        `Permission required: sign in with Google to ask ${OWNER_DISPLAY_NAME} (${OWNER_EMAIL}) before making changes.`
      );
      setActiveSection('approvals');
      return;
    }
    void (async () => {
      try {
        await submitChangeRequest(user, draft);
        setSubmittedBanner({
          actionType: draft.actionType,
          entityType: draft.entityType,
          targetLabel: draft.targetLabel,
          summary: draft.summary,
        });
        notify(
          `Request sent to ${OWNER_DISPLAY_NAME} (${OWNER_EMAIL}) for approval before applying.`
        );
      } catch (err) {
        notify(
          err instanceof Error
            ? err.message
            : `Could not submit approval request to ${OWNER_EMAIL}.`
        );
      }
    })();
  };

  // --- Direct workspace executors (invoked directly by Owner or after Owner approval) ---
  const execCreateCase = (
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
          updatedAt: nowIstLabel(),
          notes: [],
        },
        ...prev.cases,
      ],
    }));
    setActiveSection('cases');
    notify(`Created case ${code}: ${title}`);
    recordClubActivity('Created Case', `${code} ${title}`, `${priority} priority · ${region}`, 'Cases');
  };

  const execUpdateCaseStatus = (caseId: string, status: CaseStatus) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId ? { ...c, status, updatedAt: nowIstLabel() } : c
      ),
    }));
  };

  const execAddCaseNote = (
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
              updatedAt: nowIstLabel(),
              notes: [
                {
                  id: makeId('note'),
                  authorId: CURRENT_AGENT_ID,
                  timestamp: nowIstLabel(),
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

  const execDeleteCaseNote = (caseId: string, noteId: string) => {
    setState((prev) => ({
      ...prev,
      cases: prev.cases.map((c) =>
        c.id === caseId
          ? {
              ...c,
              updatedAt: nowIstLabel(),
              notes: c.notes.filter((n) => n.id !== noteId),
            }
          : c
      ),
    }));
  };

  const execDeleteCase = (caseId: string) => {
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

  const execAddCountry = (data: {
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
      updatedAt: nowIstLabel(),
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

  const execUpdateCountry = (id: string, patch: Partial<CountryProfile>) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === id ? { ...c, ...patch, updatedAt: nowIstLabel() } : c
      ),
    }));
  };

  const execDeleteCountry = (countryId: string) => {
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

  const execUpdateParameter = (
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
              updatedAt: nowIstLabel(),
              parameters: {
                ...c.parameters,
                [key]: { ...c.parameters[key], ...patch },
              },
            }
          : c
      ),
    }));
  };

  const execAddIndicator = (countryId: string, ind: Omit<StatisticalIndicator, 'id'>) => {
    setState((prev) => ({
      ...prev,
      countries: prev.countries.map((c) =>
        c.id === countryId
          ? {
              ...c,
              updatedAt: nowIstLabel(),
              indicators: [...c.indicators, { ...ind, id: makeId('ind') }],
            }
          : c
      ),
    }));
  };

  const execMergeLiveIndicators = (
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
          updatedAt: nowIstLabel(),
          indicators: [...added, ...kept],
        };
      }),
    }));
  };

  const execDeleteIndicator = (countryId: string, indId: string) => {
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

  const execAddResearchItem = (
    item: Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const now = nowIstLabel();
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Saved Research', item.title, `${item.itemType} · ${item.evidenceClass}`),
      researchItems: [
        { ...item, id: makeId('res'), createdAt: now, updatedAt: now },
        ...prev.researchItems,
      ],
    }));
  };

  const execDeleteResearchItem = (id: string) => {
    setState((prev) => ({
      ...prev,
      researchItems: prev.researchItems.filter((r) => r.id !== id),
    }));
  };

  const execAddTimelineEvent = (ev: Omit<TimelineEvent, 'id'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Logged Event', ev.title, `${ev.date} · ${ev.category}`),
      timelineEvents: [{ ...ev, id: makeId('tl') }, ...prev.timelineEvents],
    }));
  };

  const execDeleteTimelineEvent = (id: string) => {
    setState((prev) => ({
      ...prev,
      timelineEvents: prev.timelineEvents.filter((t) => t.id !== id),
    }));
  };

  const execAckAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === alertId ? { ...a, acknowledged: !a.acknowledged } : a
      ),
    }));
  };

  const execDeleteAlert = (alertId: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((a) => a.id !== alertId),
    }));
    notify('Alert removed.');
  };

  const execAddAlert = (alert: Omit<IndicatorAlert, 'id'>) => {
    const newAlert: IndicatorAlert = { ...alert, id: makeId('alt') };
    setState((prev) => ({
      ...prev,
      alerts: [newAlert, ...prev.alerts],
      auditLog: [
        {
          id: makeId('aud'),
          timestamp: nowIstLabel(),
          actorId: CURRENT_AGENT_ID,
          action: 'Added warning alert',
          target: alert.title,
          detail: `${alert.severity} · ${alert.category || alert.indicator}`,
        },
        ...prev.auditLog,
      ].slice(0, 80),
    }));
    notify(`Logged early warning: "${alert.title}".`);
    recordClubActivity('Logged Alert', alert.title, `${alert.severity} · ${alert.category || alert.indicator}`, 'Early Warning');
  };

  const execUpdateAlertStatus = (alertId: string, status: WarningStatus) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((a) =>
        a.id === alertId
          ? { ...a, status, acknowledged: status !== 'Open' }
          : a
      ),
    }));
    notify(`Warning status updated to ${status}.`);
  };

  const execSaveReportVersion = (version: Omit<ReportVersionRecord, 'id'>) => {
    const record: ReportVersionRecord = { ...version, id: makeId('repv') };
    setState((prev) => ({
      ...prev,
      reportVersions: [record, ...(prev.reportVersions ?? [])].slice(0, 30),
      auditLog: [
        {
          id: makeId('aud'),
          timestamp: nowIstLabel(),
          actorId: CURRENT_AGENT_ID,
          action: 'Saved report version',
          target: `${version.title} (v${version.versionNumber})`,
          detail: `Status: ${version.status}`,
        },
        ...prev.auditLog,
      ].slice(0, 80),
    }));
    recordClubActivity('Saved Report Version', `${version.title} v${version.versionNumber}`, `Status: ${version.status}`, 'Report Studio');
  };

  const execUpdateReportVersionStatus = (id: string, status: ReportReviewStatus, note?: string) => {
    setState((prev) => ({
      ...prev,
      reportVersions: (prev.reportVersions ?? []).map((v) =>
        v.id === id
          ? {
              ...v,
              status,
              reviewedBy: status === 'Approved' ? OWNER_DISPLAY_NAME : v.reviewedBy,
              reviewNote: note ?? v.reviewNote,
            }
          : v
      ),
    }));
    notify(`Report version marked ${status}.`);
  };

  const execDeleteReportVersion = (id: string) => {
    setState((prev) => ({
      ...prev,
      reportVersions: (prev.reportVersions ?? []).filter((v) => v.id !== id),
    }));
    notify('Report version removed.');
  };

  const execAddObservation = (obs: Omit<HistoricalObservation, 'id'>) => {
    const record: HistoricalObservation = { ...obs, id: makeId('obs') };
    setState((prev) => ({
      ...prev,
      historicalObservations: [record, ...(prev.historicalObservations ?? [])].slice(0, 40),
    }));
    notify(`Saved historical observation "${obs.title}".`);
  };

  const execDeleteObservation = (obsId: string) => {
    setState((prev) => ({
      ...prev,
      historicalObservations: (prev.historicalObservations ?? []).filter((o) => o.id !== obsId),
    }));
    notify('Historical observation removed.');
  };

  const execSaveDirectorateRun = (run: Omit<DirectorateRunRecord, 'id'>) => {
    const record: DirectorateRunRecord = { ...run, id: makeId('dir') };
    setState((prev) => ({
      ...prev,
      directorateRuns: [record, ...(prev.directorateRuns ?? [])].slice(0, 24),
    }));
  };

  const execDeleteDirectorateRun = (runId: string) => {
    setState((prev) => ({
      ...prev,
      directorateRuns: (prev.directorateRuns ?? []).filter((r) => r.id !== runId),
    }));
    notify('Directorate run removed.');
  };

  const execToggleTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      calendarTasks: prev.calendarTasks.map((t) =>
        t.id === taskId ? { ...t, completed: !t.completed } : t
      ),
    }));
  };

  const execAddTask = (title: string, dueDate: string) => {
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

  const execDeleteTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      calendarTasks: prev.calendarTasks.filter((t) => t.id !== taskId),
    }));
    notify('Task deleted.');
  };

  const execUpdateSwot = (countryId: string, board: SwotBoard) => {
    setState((prev) => ({
      ...prev,
      swotByCountry: { ...prev.swotByCountry, [countryId]: board },
    }));
  };

  const execUpdatePestle = (countryId: string, board: PestleBoard) => {
    setState((prev) => ({
      ...prev,
      pestleByCountry: { ...prev.pestleByCountry, [countryId]: board },
    }));
  };

  const execAddRisk = (item: Omit<RiskDependencyItem, 'id'>) => {
    setState((prev) => ({
      ...prev,
      riskDependencies: [{ ...item, id: makeId('rk') }, ...prev.riskDependencies],
    }));
  };

  const execDeleteRisk = (id: string) => {
    setState((prev) => ({
      ...prev,
      riskDependencies: prev.riskDependencies.filter((r) => r.id !== id),
    }));
  };

  const execAddScenario = (item: Omit<ScenarioModel, 'id'>) => {
    setState((prev) => ({
      ...prev,
      scenarios: [{ ...item, id: makeId('scn') }, ...prev.scenarios],
    }));
  };

  const execDeleteScenario = (id: string) => {
    setState((prev) => ({
      ...prev,
      scenarios: prev.scenarios.filter((s) => s.id !== id),
    }));
  };

  const execUpdateCriterionWeight = (id: string, weight: number) => {
    setState((prev) => ({
      ...prev,
      frameworkCriteria: prev.frameworkCriteria.map((c) =>
        c.id === id ? { ...c, weight } : c
      ),
    }));
  };

  const execUpdateFrameworkScore = (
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

  const execAddCriterion = (label: string, weight: number) => {
    setState((prev) => ({
      ...prev,
      frameworkCriteria: [
        ...prev.frameworkCriteria,
        { id: makeId('crit'), label, weight },
      ],
    }));
  };

  const execDeleteCriterion = (criterionId: string) => {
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

  const execSaveAchMatrix = (matrix: AchMatrix) => {
    setState((prev) => {
      const current = prev.achMatrices ?? [];
      const exists = current.some((m) => m.id === matrix.id);
      const updated = exists
        ? current.map((m) => (m.id === matrix.id ? matrix : m))
        : [matrix, ...current];
      return {
        ...prev,
        achMatrices: updated,
        auditLog: prependAudit(
          prev,
          exists ? 'Updated ACH Matrix' : 'Created ACH Matrix',
          matrix.title,
          `${matrix.hypotheses.length} hypotheses · ${matrix.evidenceRows.length} evidence rows`
        ),
      };
    });
    recordClubActivity(
      'ACH Matrix Update',
      matrix.title,
      `${matrix.hypotheses.length} competing hypotheses evaluated`,
      'Analysis Centre'
    );
  };

  const execDeleteAchMatrix = (id: string) => {
    setState((prev) => ({
      ...prev,
      achMatrices: (prev.achMatrices ?? []).filter((m) => m.id !== id),
    }));
    notify('Removed ACH matrix.');
  };

  const execSaveConclusion = (conclusion: EvidenceConclusion) => {
    setState((prev) => {
      const current = prev.conclusions ?? [];
      const exists = current.some((c) => c.id === conclusion.id);
      const updated = exists
        ? current.map((c) => (c.id === conclusion.id ? conclusion : c))
        : [conclusion, ...current];
      return {
        ...prev,
        conclusions: updated,
        auditLog: prependAudit(
          prev,
          exists ? 'Updated Analytical Conclusion' : 'Added Analytical Conclusion',
          conclusion.title,
          `${conclusion.confidence} (${conclusion.probabilityPct}%) · ${conclusion.supportingEvidence.length} supporting / ${conclusion.contradictoryEvidence.length} contradictory`
        ),
      };
    });
    recordClubActivity(
      'Evidence-to-Conclusion Update',
      conclusion.title,
      `${conclusion.confidence} confidence (${conclusion.probabilityPct}%)`,
      'Analysis Centre'
    );
  };

  const execDeleteConclusion = (id: string) => {
    setState((prev) => ({
      ...prev,
      conclusions: (prev.conclusions ?? []).filter((c) => c.id !== id),
    }));
    notify('Removed analytical conclusion.');
  };

  const execAddBacktest = (record: Omit<ForecastBacktestRecord, 'id'>) => {
    setState((prev) => ({
      ...prev,
      forecastBacktests: [
        { ...record, id: makeId('bt') },
        ...(prev.forecastBacktests ?? []),
      ],
      auditLog: prependAudit(
        prev,
        'Logged Forecast Backtest',
        record.question,
        `${record.predictedPct}% (${record.horizon})`
      ),
    }));
    notify('Logged forecast for Brier backtesting.');
  };

  const execResolveBacktest = (
    id: string,
    outcome: ForecastBacktestOutcome,
    actualNotes?: string
  ) => {
    setState((prev) => ({
      ...prev,
      forecastBacktests: (prev.forecastBacktests ?? []).map((r) =>
        r.id === id
          ? {
              ...r,
              outcome,
              resolvedDate: nowIstDate(),
              actualNotes: actualNotes?.trim() || r.actualNotes,
            }
          : r
      ),
    }));
    notify(`Resolved forecast outcome as "${outcome}".`);
  };

  const execDeleteBacktest = (id: string) => {
    setState((prev) => ({
      ...prev,
      forecastBacktests: (prev.forecastBacktests ?? []).filter((r) => r.id !== id),
    }));
    notify('Removed forecast backtest entry.');
  };

  const execSaveInvestigation = (inv: IntelligenceInvestigation) => {
    setState((prev) => {
      const current = prev.investigations ?? [];
      const exists = current.some((i) => i.id === inv.id);
      const updated = exists
        ? current.map((i) => (i.id === inv.id ? inv : i))
        : [inv, ...current];
      return {
        ...prev,
        investigations: updated,
        auditLog: prependAudit(
          prev,
          exists ? 'Updated Investigation' : 'Created Investigation',
          inv.title,
          `${inv.judgmentConfidence} (${inv.judgmentProbabilityPct}%) · ${inv.evidencePool.length} evidence items · ${inv.gaps.length} gaps`
        ),
      };
    });
    setSelectedInvestigationId(inv.id);
    recordClubActivity(
      'Analysis Engine Update',
      inv.title,
      `${inv.judgmentConfidence} (${inv.judgmentProbabilityPct}%)`,
      'Analysis Engine'
    );
  };

  const execDeleteInvestigation = (id: string) => {
    setState((prev) => ({
      ...prev,
      investigations: (prev.investigations ?? []).filter((i) => i.id !== id),
    }));
    notify('Removed investigation from Analysis Engine.');
  };

  const execSyncCausalToGraph = (
    targetCaseId: string,
    nodes: CausalNode[],
    edges: CausalEdge[],
    invTitle: string
  ) => {
    setState((prev) => {
      const addedEntities: IntelEntity[] = [];
      const idMap = new Map<string, string>();
      const currentByName = new Map(
        prev.entities.map((e) => [e.name.trim().toLowerCase(), e.id])
      );
      let idx = 0;
      for (const node of nodes) {
        const key = node.label.trim().toLowerCase();
        const found = currentByName.get(key);
        if (found) {
          idMap.set(node.id, found);
        } else {
          const newId = makeId('ent');
          idMap.set(node.id, newId);
          currentByName.set(key, newId);
          addedEntities.push({
            id: newId,
            caseId: targetCaseId,
            name: node.label,
            type:
              node.role === 'Driver'
                ? 'Infrastructure'
                : node.role === 'Outcome'
                  ? 'Vessel'
                  : 'Organization',
            notes: `Synced from Causal Analysis (${invTitle}) · Role: ${node.role}`,
            x: typeof node.x === 'number' ? node.x : 120 + (idx % 4) * 165,
            y: typeof node.y === 'number' ? node.y : 100 + Math.floor(idx / 4) * 115,
          });
          idx += 1;
        }
      }
      const existingLinkPairs = new Set(
        prev.links.map((l) => `${l.fromId}->${l.toId}:${l.relationship}`)
      );
      const addedLinks: EntityLink[] = [];
      for (const edge of edges) {
        const fromId = idMap.get(edge.fromNodeId);
        const toId = idMap.get(edge.toNodeId);
        if (!fromId || !toId) continue;
        const rel = `${edge.mechanism} (${edge.polarity})`;
        const sig = `${fromId}->${toId}:${rel}`;
        if (!existingLinkPairs.has(sig)) {
          existingLinkPairs.add(sig);
          addedLinks.push({
            id: makeId('lnk'),
            caseId: targetCaseId,
            fromId,
            toId,
            relationship: rel,
            confidence: edge.isAssumed
              ? 'Possible'
              : edge.strength === 'Direct'
                ? 'Confirmed'
                : 'Assessed',
            source: edge.sourceCitation,
          });
        }
      }
      return {
        ...prev,
        entities: [...prev.entities, ...addedEntities],
        links: [...prev.links, ...addedLinks],
        auditLog: prependAudit(
          prev,
          'Synced Causal Graph',
          invTitle,
          `+${addedEntities.length} entities, +${addedLinks.length} links pushed to Knowledge Graph.`
        ),
      };
    });
    notify(`Synced ${nodes.length} causal nodes and ${edges.length} links to Knowledge Graph.`);
  };

  const execAddPin = (pin: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Added Pin', pin.title, `${pin.category} (${pin.lat.toFixed(3)}, ${pin.lng.toFixed(3)})`),
      pins: [
        {
          ...pin,
          id: makeId('pin'),
          capturedAt: nowIstLabel(),
          addedById: CURRENT_AGENT_ID,
        },
        ...prev.pins,
      ],
    }));
  };

  const execDeletePin = (pinId: string) => {
    setState((prev) => ({
      ...prev,
      pins: prev.pins.filter((p) => p.id !== pinId),
    }));
  };

  const execAddOverlay = (overlay: Omit<MapOverlay, 'id'>) => {
    setState((prev) => ({
      ...prev,
      overlays: [{ ...overlay, id: makeId('ov') }, ...prev.overlays],
    }));
  };

  const execDeleteOverlay = (overlayId: string) => {
    setState((prev) => ({
      ...prev,
      overlays: prev.overlays.filter((o) => o.id !== overlayId),
    }));
  };

  const execAddSource = (src: Omit<HumintSource, 'id' | 'handlerId'>) => {
    setState((prev) => ({
      ...prev,
      auditLog: prependAudit(prev, 'Logged HUMINT', src.codename, `Admiralty ${src.reliability}${src.credibility}`),
      humintSources: [
        { ...src, id: makeId('src'), handlerId: CURRENT_AGENT_ID },
        ...prev.humintSources,
      ],
    }));
  };

  const execDeleteSource = (id: string) => {
    setState((prev) => ({
      ...prev,
      humintSources: prev.humintSources.filter((s) => s.id !== id),
    }));
  };

  const execAddEntity = (entity: Omit<IntelEntity, 'id'>) => {
    setState((prev) => ({
      ...prev,
      entities: [...prev.entities, { ...entity, id: makeId('ent') }],
    }));
  };

  const handleUpdateEntityCoords = (
    entityId: string,
    coords: { lat: number; lng: number; entitySubtype?: string; observedAt?: string }
  ) => {
    setState((prev) => ({
      ...prev,
      entities: prev.entities.map((e) =>
        e.id === entityId
          ? {
              ...e,
              lat: coords.lat,
              lng: coords.lng,
              ...(coords.entitySubtype ? { entitySubtype: coords.entitySubtype } : {}),
              ...(coords.observedAt ? { observedAt: coords.observedAt } : {}),
            }
          : e
      ),
    }));
  };

  const execDeleteEntity = (id: string) => {
    setState((prev) => ({
      ...prev,
      entities: prev.entities.filter((e) => e.id !== id),
      links: prev.links.filter((l) => l.fromId !== id && l.toId !== id),
    }));
  };

  const execAddLink = (link: Omit<EntityLink, 'id'>) => {
    setState((prev) => ({
      ...prev,
      links: [...prev.links, { ...link, id: makeId('lnk') }],
    }));
  };

  const execDeleteLink = (id: string) => {
    setState((prev) => ({
      ...prev,
      links: prev.links.filter((l) => l.id !== id),
    }));
  };

  const execSaveDispatch = (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => {
    setState((prev) => ({
      ...prev,
      newsDispatches: [
        { ...dispatch, id: makeId('news'), savedById: CURRENT_AGENT_ID },
        ...prev.newsDispatches,
      ],
    }));
  };

  const execDeleteDispatch = (id: string) => {
    setState((prev) => ({
      ...prev,
      newsDispatches: prev.newsDispatches.filter((d) => d.id !== id),
    }));
  };

  const execSaveClubMember = (
    member: Omit<ClubMemberRecord, 'id' | 'joinedAtIso' | 'lastActiveIso' | 'initials'> & { id?: string }
  ) => {
    const nowIso = new Date().toISOString();
    const id = member.id || makeId('club');
    const nextRecord: ClubMemberRecord = {
      id,
      uid: member.uid,
      displayName: member.displayName,
      designation: member.designation,
      unit: member.unit,
      clubTier: member.clubTier,
      statusBadge: member.statusBadge,
      bio: member.bio,
      specialties: member.specialties,
      avatarUrl: member.avatarUrl,
      initials: makeInitials(member.displayName),
      lastAction: member.lastAction ?? 'Designation updated in Club',
      actionsCount: member.actionsCount ?? 0,
      joinedAtIso: nowIso,
      lastActiveIso: nowIso,
      isLiveAccount: member.isLiveAccount,
    };
    setState((prev) => {
      const current = prev.clubMembers ?? [];
      const exists = current.some((m) => m.id === id);
      const updated = exists
        ? current.map((m) =>
            m.id === id
              ? { ...m, ...nextRecord, joinedAtIso: m.joinedAtIso, initials: makeInitials(nextRecord.displayName) }
              : m
          )
        : [nextRecord, ...current];
      return {
        ...prev,
        clubMembers: updated,
        auditLog: prependAudit(
          prev,
          exists ? 'Updated Club Member' : 'Added Club Member',
          nextRecord.displayName,
          `${nextRecord.designation} · ${nextRecord.clubTier}`
        ),
      };
    });
    notify(`Saved Club profile for ${member.displayName} (${member.designation}).`);
    recordClubActivity(
      'Club Roster Update',
      member.displayName,
      `${member.designation} · ${member.clubTier}`,
      'Users & Owner Club'
    );
  };

  const execDeleteClubMember = (memberId: string, isLiveCloud = false) => {
    if (isLiveCloud && isOwnerUser(user)) {
      void deleteCloudClubMember(memberId).catch(() => {
        // Fallback already reflected in local state if offline
      });
    }
    setState((prev) => {
      const current = prev.clubMembers ?? [];
      const removed = current.find((m) => m.id === memberId);
      return {
        ...prev,
        clubMembers: current.filter((m) => m.id !== memberId),
        auditLog: removed
          ? prependAudit(prev, 'Removed Club Member', removed.displayName, removed.designation)
          : prev.auditLog,
      };
    });
    notify('Removed member from Users & Owner Club.');
  };

  // --- Owner-gated public handlers ---
  const handleCreateCase = (
    title: string,
    region: string,
    priority: CasePriority,
    summary: string
  ) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Case',
        targetLabel: title,
        summary: `Create ${priority}-priority case "${title}" in ${region}.`,
        operation: 'createCase',
        payload: { title, region, priority, summary },
      },
      () => execCreateCase(title, region, priority, summary)
    );
  };

  const handleUpdateCaseStatus = (caseId: string, status: CaseStatus) => {
    const target = state.cases.find((c) => c.id === caseId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Case Status',
        targetLabel: target?.code || caseId,
        summary: `Change status of ${target?.title || caseId} to ${status}.`,
        operation: 'updateCaseStatus',
        payload: { caseId, status },
      },
      () => execUpdateCaseStatus(caseId, status)
    );
  };

  const handleAddCaseNote = (
    caseId: string,
    category: CaseNote['category'],
    text: string
  ) => {
    const target = state.cases.find((c) => c.id === caseId);
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Case Note',
        targetLabel: target?.code || caseId,
        summary: `Add ${category}: ${text.slice(0, 120)}`,
        operation: 'addCaseNote',
        payload: { caseId, category, text },
      },
      () => execAddCaseNote(caseId, category, text)
    );
  };

  const handleDeleteCaseNote = (caseId: string, noteId: string) => {
    const target = state.cases.find((c) => c.id === caseId);
    const note = target?.notes.find((n) => n.id === noteId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Case Note',
        targetLabel: target?.code || caseId,
        summary: `Delete ${note?.category || 'note'}: ${(note?.text || '').slice(0, 120)}`,
        operation: 'deleteCaseNote',
        payload: { caseId, noteId },
      },
      () => execDeleteCaseNote(caseId, noteId)
    );
  };

  const handleDeleteCase = (caseId: string) => {
    const target = state.cases.find((c) => c.id === caseId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Case',
        targetLabel: target ? `${target.code} ${target.title}` : caseId,
        summary: `Delete investigation case ${target?.title || caseId}.`,
        operation: 'deleteCase',
        payload: { caseId },
      },
      () => execDeleteCase(caseId)
    );
  };

  const handleAddCountry = (data: {
    name: string;
    isoCode: string;
    region: string;
    capital: string;
    lat: number;
    lng: number;
    overview: string;
  }) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Country Profile',
        targetLabel: `${data.name} (${data.isoCode})`,
        summary: `Add country profile for ${data.name} in ${data.region}.`,
        operation: 'addCountry',
        payload: { data },
      },
      () => execAddCountry(data)
    );
  };

  const handleUpdateCountry = (id: string, patch: Partial<CountryProfile>) => {
    const target = state.countries.find((c) => c.id === id);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Country Profile',
        targetLabel: target?.name || id,
        summary: `Update ${Object.keys(patch).join(', ')} on ${target?.name || id}.`,
        operation: 'updateCountry',
        payload: { id, patch },
      },
      () => execUpdateCountry(id, patch)
    );
  };

  const handleDeleteCountry = (countryId: string) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Country Profile',
        targetLabel: target?.name || countryId,
        summary: `Delete country profile for ${target?.name || countryId} and linked scores/risks.`,
        operation: 'deleteCountry',
        payload: { countryId },
      },
      () => execDeleteCountry(countryId)
    );
  };

  const handleUpdateParameter = (
    countryId: string,
    key: CountryParameterKey,
    patch: { notes?: string; evidenceClass?: EvidenceClass; sources?: string }
  ) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Country Parameter',
        targetLabel: `${target?.name || countryId} · ${key}`,
        summary: `Update parameter "${key}" for ${target?.name || countryId}.`,
        operation: 'updateParameter',
        payload: { countryId, key, patch },
      },
      () => execUpdateParameter(countryId, key, patch)
    );
  };

  const handleAddIndicator = (countryId: string, ind: Omit<StatisticalIndicator, 'id'>) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Country Indicator',
        targetLabel: `${target?.name || countryId} · ${ind.label}`,
        summary: `Add indicator ${ind.label} = ${ind.value} (${ind.year}).`,
        operation: 'addIndicator',
        payload: { countryId, ind },
      },
      () => execAddIndicator(countryId, ind)
    );
  };

  const handleMergeLiveIndicators = (
    countryId: string,
    inds: Array<Omit<StatisticalIndicator, 'id'>>
  ) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Live Indicators',
        targetLabel: target?.name || countryId,
        summary: `Merge ${inds.length} World Bank indicators into ${target?.name || countryId}.`,
        operation: 'mergeLiveIndicators',
        payload: { countryId, inds },
      },
      () => execMergeLiveIndicators(countryId, inds)
    );
  };

  const handleDeleteIndicator = (countryId: string, indId: string) => {
    const target = state.countries.find((c) => c.id === countryId);
    const ind = target?.indicators.find((i) => i.id === indId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Country Indicator',
        targetLabel: `${target?.name || countryId} · ${ind?.label || indId}`,
        summary: `Delete indicator "${ind?.label || indId}" from ${target?.name || countryId}.`,
        operation: 'deleteIndicator',
        payload: { countryId, indId },
      },
      () => execDeleteIndicator(countryId, indId)
    );
  };

  const handleAddResearchItem = (
    item: Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Research Item',
        targetLabel: item.title,
        summary: `Add ${item.itemType} (${item.evidenceClass}): ${item.title}.`,
        operation: 'addResearchItem',
        payload: { item },
      },
      () => execAddResearchItem(item)
    );
  };

  const handleDeleteResearchItem = (id: string) => {
    const target = state.researchItems.find((r) => r.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Research Item',
        targetLabel: target?.title || id,
        summary: `Delete research item "${target?.title || id}".`,
        operation: 'deleteResearchItem',
        payload: { id },
      },
      () => execDeleteResearchItem(id)
    );
  };

  const handleAddTimelineEvent = (ev: Omit<TimelineEvent, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Timeline Event',
        targetLabel: ev.title,
        summary: `Add ${ev.category} event on ${ev.date}: ${ev.title}.`,
        operation: 'addTimelineEvent',
        payload: { ev },
      },
      () => execAddTimelineEvent(ev)
    );
  };

  const handleDeleteTimelineEvent = (id: string) => {
    const target = state.timelineEvents.find((t) => t.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Timeline Event',
        targetLabel: target?.title || id,
        summary: `Delete timeline event "${target?.title || id}".`,
        operation: 'deleteTimelineEvent',
        payload: { id },
      },
      () => execDeleteTimelineEvent(id)
    );
  };

  const handleAckAlert = (alertId: string) => {
    const target = state.alerts.find((a) => a.id === alertId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Alert',
        targetLabel: target?.title || alertId,
        summary: `${target?.acknowledged ? 'Reopen' : 'Acknowledge'} alert "${target?.title || alertId}".`,
        operation: 'ackAlert',
        payload: { alertId },
      },
      () => execAckAlert(alertId)
    );
  };

  const handleDeleteAlert = (alertId: string) => {
    const target = state.alerts.find((a) => a.id === alertId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Alert',
        targetLabel: target?.title || alertId,
        summary: `Delete alert "${target?.title || alertId}".`,
        operation: 'deleteAlert',
        payload: { alertId },
      },
      () => execDeleteAlert(alertId)
    );
  };

  const handleAddAlert = (alert: Omit<IndicatorAlert, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Early Warning Alert',
        targetLabel: alert.title,
        summary: `Add ${alert.severity} warning "${alert.title}" (${alert.category || alert.indicator}).`,
        operation: 'addAlert',
        payload: { alert },
      },
      () => execAddAlert(alert)
    );
  };

  const handleUpdateAlertStatus = (alertId: string, status: WarningStatus) => {
    const target = state.alerts.find((a) => a.id === alertId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Early Warning Alert',
        targetLabel: target?.title || alertId,
        summary: `Update warning "${target?.title || alertId}" status to ${status}.`,
        operation: 'updateAlertStatus',
        payload: { alertId, status },
      },
      () => execUpdateAlertStatus(alertId, status)
    );
  };

  const handleSaveReportVersion = (version: Omit<ReportVersionRecord, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Report Version',
        targetLabel: `${version.title} v${version.versionNumber}`,
        summary: `Save report snapshot "${version.title}" v${version.versionNumber} (${version.status}).`,
        operation: 'saveReportVersion',
        payload: { version },
      },
      () => execSaveReportVersion(version)
    );
  };

  const handleUpdateReportVersionStatus = (id: string, status: ReportReviewStatus, note?: string) => {
    const target = (state.reportVersions ?? []).find((v) => v.id === id);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Report Version',
        targetLabel: target ? `${target.title} v${target.versionNumber}` : id,
        summary: `Update report version status to ${status}.`,
        operation: 'updateReportVersionStatus',
        payload: { id, status, note },
      },
      () => execUpdateReportVersionStatus(id, status, note)
    );
  };

  const handleDeleteReportVersion = (id: string) => {
    const target = (state.reportVersions ?? []).find((v) => v.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Report Version',
        targetLabel: target ? `${target.title} v${target.versionNumber}` : id,
        summary: `Delete report version snapshot.`,
        operation: 'deleteReportVersion',
        payload: { id },
      },
      () => execDeleteReportVersion(id)
    );
  };

  const handleAddObservation = (obs: Omit<HistoricalObservation, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Historical Observation',
        targetLabel: obs.title,
        summary: `Log historical imagery comparison "${obs.title}".`,
        operation: 'addObservation',
        payload: { obs },
      },
      () => execAddObservation(obs)
    );
  };

  const handleDeleteObservation = (obsId: string) => {
    const target = (state.historicalObservations ?? []).find((o) => o.id === obsId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Historical Observation',
        targetLabel: target?.title || obsId,
        summary: `Delete historical observation "${target?.title || obsId}".`,
        operation: 'deleteObservation',
        payload: { obsId },
      },
      () => execDeleteObservation(obsId)
    );
  };

  const handleSaveDirectorateRun = (run: Omit<DirectorateRunRecord, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'AI Directorate Run',
        targetLabel: run.roleLabel,
        summary: `Save ${run.roleLabel} analysis run.`,
        operation: 'saveDirectorateRun',
        payload: { run },
      },
      () => execSaveDirectorateRun(run)
    );
  };

  const handleDeleteDirectorateRun = (runId: string) => {
    const target = (state.directorateRuns ?? []).find((r) => r.id === runId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'AI Directorate Run',
        targetLabel: target?.roleLabel || runId,
        summary: `Delete AI Directorate run.`,
        operation: 'deleteDirectorateRun',
        payload: { runId },
      },
      () => execDeleteDirectorateRun(runId)
    );
  };

  const handleToggleTask = (taskId: string) => {
    const target = state.calendarTasks.find((t) => t.id === taskId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Calendar Task',
        targetLabel: target?.title || taskId,
        summary: `Mark task "${target?.title || taskId}" as ${target?.completed ? 'open' : 'completed'}.`,
        operation: 'toggleTask',
        payload: { taskId },
      },
      () => execToggleTask(taskId)
    );
  };

  const handleAddTask = (title: string, dueDate: string) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Calendar Task',
        targetLabel: title,
        summary: `Add task "${title}" due ${dueDate}.`,
        operation: 'addTask',
        payload: { title, dueDate },
      },
      () => execAddTask(title, dueDate)
    );
  };

  const handleDeleteTask = (taskId: string) => {
    const target = state.calendarTasks.find((t) => t.id === taskId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Calendar Task',
        targetLabel: target?.title || taskId,
        summary: `Delete task "${target?.title || taskId}".`,
        operation: 'deleteTask',
        payload: { taskId },
      },
      () => execDeleteTask(taskId)
    );
  };

  const handleUpdateSwot = (countryId: string, board: SwotBoard) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'SWOT Board',
        targetLabel: target?.name || countryId,
        summary: `Update SWOT board for ${target?.name || countryId}.`,
        operation: 'updateSwot',
        payload: { countryId, board },
      },
      () => execUpdateSwot(countryId, board)
    );
  };

  const handleUpdatePestle = (countryId: string, board: PestleBoard) => {
    const target = state.countries.find((c) => c.id === countryId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'PESTLE Board',
        targetLabel: target?.name || countryId,
        summary: `Update PESTLE board for ${target?.name || countryId}.`,
        operation: 'updatePestle',
        payload: { countryId, board },
      },
      () => execUpdatePestle(countryId, board)
    );
  };

  const handleAddRisk = (item: Omit<RiskDependencyItem, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Risk Item',
        targetLabel: item.subject,
        summary: `Add ${item.domain} risk "${item.subject}" (${item.exposure} exposure).`,
        operation: 'addRisk',
        payload: { item },
      },
      () => execAddRisk(item)
    );
  };

  const handleDeleteRisk = (id: string) => {
    const target = state.riskDependencies.find((r) => r.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Risk Item',
        targetLabel: target?.subject || id,
        summary: `Delete risk "${target?.subject || id}".`,
        operation: 'deleteRisk',
        payload: { id },
      },
      () => execDeleteRisk(id)
    );
  };

  const handleAddScenario = (item: Omit<ScenarioModel, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Scenario Model',
        targetLabel: item.title,
        summary: `Add scenario "${item.title}" (${item.horizon}).`,
        operation: 'addScenario',
        payload: { item },
      },
      () => execAddScenario(item)
    );
  };

  const handleDeleteScenario = (id: string) => {
    const target = state.scenarios.find((s) => s.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Scenario Model',
        targetLabel: target?.title || id,
        summary: `Delete scenario "${target?.title || id}".`,
        operation: 'deleteScenario',
        payload: { id },
      },
      () => execDeleteScenario(id)
    );
  };

  const handleUpdateCriterionWeight = (id: string, weight: number) => {
    const target = state.frameworkCriteria.find((c) => c.id === id);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Scoring Criterion',
        targetLabel: target?.label || id,
        summary: `Change weight of "${target?.label || id}" to ${weight}.`,
        operation: 'updateCriterionWeight',
        payload: { id, weight },
      },
      () => execUpdateCriterionWeight(id, weight)
    );
  };

  const handleUpdateFrameworkScore = (
    countryId: string,
    criterionId: string,
    score: number
  ) => {
    const country = state.countries.find((c) => c.id === countryId);
    const crit = state.frameworkCriteria.find((c) => c.id === criterionId);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Framework Score',
        targetLabel: `${country?.name || countryId} · ${crit?.label || criterionId}`,
        summary: `Set ${country?.name || countryId} score for "${crit?.label || criterionId}" to ${score}.`,
        operation: 'updateFrameworkScore',
        payload: { countryId, criterionId, score },
      },
      () => execUpdateFrameworkScore(countryId, criterionId, score)
    );
  };

  const handleAddCriterion = (label: string, weight: number) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Scoring Criterion',
        targetLabel: label,
        summary: `Add scoring criterion "${label}" with weight ${weight}.`,
        operation: 'addCriterion',
        payload: { label, weight },
      },
      () => execAddCriterion(label, weight)
    );
  };

  const handleDeleteCriterion = (criterionId: string) => {
    const target = state.frameworkCriteria.find((c) => c.id === criterionId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Scoring Criterion',
        targetLabel: target?.label || criterionId,
        summary: `Delete scoring criterion "${target?.label || criterionId}".`,
        operation: 'deleteCriterion',
        payload: { criterionId },
      },
      () => execDeleteCriterion(criterionId)
    );
  };

  const handleSaveAchMatrix = (matrix: AchMatrix) => {
    const exists = (state.achMatrices ?? []).some((m) => m.id === matrix.id);
    runOrRequest(
      {
        actionType: exists ? 'edit' : 'add',
        entityType: 'ACH Matrix',
        targetLabel: matrix.title,
        summary: `${exists ? 'Update' : 'Create'} ACH matrix "${matrix.title}".`,
        operation: 'saveAchMatrix',
        payload: { matrix },
      },
      () => execSaveAchMatrix(matrix)
    );
  };

  const handleDeleteAchMatrix = (id: string) => {
    const target = (state.achMatrices ?? []).find((m) => m.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'ACH Matrix',
        targetLabel: target?.title || id,
        summary: `Delete ACH matrix "${target?.title || id}".`,
        operation: 'deleteAchMatrix',
        payload: { id },
      },
      () => execDeleteAchMatrix(id)
    );
  };

  const handleSaveConclusion = (conclusion: EvidenceConclusion) => {
    const exists = (state.conclusions ?? []).some((c) => c.id === conclusion.id);
    runOrRequest(
      {
        actionType: exists ? 'edit' : 'add',
        entityType: 'Evidence Conclusion',
        targetLabel: conclusion.title,
        summary: `${exists ? 'Update' : 'Create'} conclusion "${conclusion.title}" (${conclusion.confidence} · ${conclusion.probabilityPct}%).`,
        operation: 'saveConclusion',
        payload: { conclusion },
      },
      () => execSaveConclusion(conclusion)
    );
  };

  const handleDeleteConclusion = (id: string) => {
    const target = (state.conclusions ?? []).find((c) => c.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Evidence Conclusion',
        targetLabel: target?.title || id,
        summary: `Delete analytical conclusion "${target?.title || id}".`,
        operation: 'deleteConclusion',
        payload: { id },
      },
      () => execDeleteConclusion(id)
    );
  };

  const handleSaveInvestigation = (inv: IntelligenceInvestigation) => {
    const exists = (state.investigations ?? []).some((i) => i.id === inv.id);
    runOrRequest(
      {
        actionType: exists ? 'edit' : 'add',
        entityType: 'Intelligence Investigation',
        targetLabel: inv.title,
        summary: `${exists ? 'Update' : 'Create'} investigation "${inv.title}" (${inv.judgmentConfidence} · ${inv.judgmentProbabilityPct}%).`,
        operation: 'saveInvestigation',
        payload: { inv },
      },
      () => execSaveInvestigation(inv)
    );
  };

  const handleDeleteInvestigation = (id: string) => {
    const target = (state.investigations ?? []).find((i) => i.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Intelligence Investigation',
        targetLabel: target?.title || id,
        summary: `Delete investigation "${target?.title || id}".`,
        operation: 'deleteInvestigation',
        payload: { id },
      },
      () => execDeleteInvestigation(id)
    );
  };

  const handleSendEvidenceToInvestigation = (ev: NormalizedEvidenceItem) => {
    const currentList = state.investigations ?? [];
    const target =
      currentList.find((i) => i.id === selectedInvestigationId) ?? currentList[0];

    if (!target) {
      const nowLabel = nowIstLabel();
      const freshInv: IntelligenceInvestigation = {
        id: makeId('inv'),
        title: `Working Investigation — ${ev.title.slice(0, 60)}`,
        intelligenceQuestion: `What is the strategic significance and corroboration status of "${ev.title}"?`,
        scopeNote: 'Created automatically from workspace evidence ingestion.',
        countryId: state.activeCountryId || undefined,
        caseId: activeCase?.id || undefined,
        createdAt: nowLabel,
        updatedAt: nowLabel,
        requirements: [
          {
            id: makeId('pir'),
            question: `Independently corroborate "${ev.title}" across >= 2 source families.`,
            priority: 'PIR',
            domain: ev.originModule,
            status: 'Open',
            rationale: 'Verify primary provenance and eliminate single-source dependency.',
            linkedEvidenceIds: [ev.id],
          },
        ],
        evidencePool: [ev],
        contradictions: [],
        gaps: [],
        linkedScenarioIds: [],
        linkedRiskIds: [],
        causalNodes: [],
        causalEdges: [],
        assumptions: [],
        indicators: [],
        supportingEvidenceIds: [],
        contradictoryEvidenceIds: [],
        analystJudgment: '',
        judgmentConfidence: 'Low',
        judgmentProbabilityPct: 50,
        executiveBriefSummary: '',
      };
      handleSaveInvestigation(freshInv);
      notify(`Created new investigation and added "${ev.title}".`);
      return;
    }

    const exists = target.evidencePool.some(
      (item) => item.id === ev.id || item.sourceOriginId === ev.sourceOriginId
    );
    if (exists) {
      notify(`"${ev.title}" is already indexed in "${target.title}".`);
      return;
    }
    const updated: IntelligenceInvestigation = {
      ...target,
      evidencePool: [ev, ...target.evidencePool],
      updatedAt: nowIstLabel(),
    };
    handleSaveInvestigation(updated);
    notify(`Ingested "${ev.title}" into "${target.title}".`);
  };

  const handleLaunchInvestigationForCountry = (countryId: string) => {
    const existing = (state.investigations ?? []).find(
      (i) => i.countryId === countryId
    );
    if (existing) {
      setSelectedInvestigationId(existing.id);
      handleNavigate('analysis', { labTab: 'engine' });
      notify(`Opened active investigation "${existing.title}".`);
      return;
    }
    const country = state.countries.find((c) => c.id === countryId);
    const harvested = harvestWorkspaceEvidence(state, { countryId });
    const nowLabel = nowIstLabel();
    const newInv: IntelligenceInvestigation = {
      id: makeId('inv'),
      title: `${country?.name || 'Country'} Strategic Assessment`,
      intelligenceQuestion: `What are the primary drivers, infrastructure dependencies, and escalation risks for ${country?.name || 'the target country'} over the next 6–12 months?`,
      scopeNote: `Harvested ${harvested.length} normalized items from country dossier, archive, alerts, and GEOINT pins.`,
      countryId,
      caseId: activeCase?.id || undefined,
      createdAt: nowLabel,
      updatedAt: nowLabel,
      requirements: [
        {
          id: makeId('pir'),
          question: `Verify key economic, trade, and security posture shifts in ${country?.name || 'target country'}.`,
          priority: 'PIR',
          domain: 'Strategic',
          status: harvested.length > 0 ? 'Partially Met' : 'Open',
          rationale: 'Establish corroborated baseline across open-source, trade, and risk reporting.',
          linkedEvidenceIds: harvested.slice(0, 4).map((e) => e.id),
        },
      ],
      evidencePool: harvested,
      contradictions: [],
      gaps:
        harvested.length < 3
          ? [
              {
                id: makeId('gap'),
                description: `Limited corroborated multi-source evidence harvested (${harvested.length} records) for ${country?.name || 'country'}.`,
                domain: 'Multi-Source Corroboration',
                severity: 'Critical',
                collectionPlan: 'Task OSINT Centre & Research Archive for independent regulatory, trade, or port disclosures.',
                status: 'Open',
              },
            ]
          : [],
      linkedScenarioIds: [],
      linkedRiskIds: [],
      causalNodes: [],
      causalEdges: [],
      assumptions: [],
      indicators: [],
      supportingEvidenceIds: [],
      contradictoryEvidenceIds: [],
      analystJudgment: '',
      judgmentConfidence: 'Low',
      judgmentProbabilityPct: 50,
      executiveBriefSummary: '',
    };
    handleSaveInvestigation(newInv);
    handleNavigate('analysis', { labTab: 'engine' });
    notify(`Launched structured investigation for ${country?.name || 'selected country'}.`);
  };

  const handlePromoteIndicatorToAlert = (
    ind: InvestigationIndicator,
    inv: IntelligenceInvestigation
  ) => {
    const countryId =
      inv.countryId || state.activeCountryId || state.countries[0]?.id || '';
    const sev: IndicatorAlert['severity'] =
      ind.status === 'Triggered'
        ? 'High'
        : ind.status === 'Watching'
          ? 'Elevated'
          : 'Info';
    const newAlert: Omit<IndicatorAlert, 'id'> = {
      countryId,
      title: `${ind.title} (${inv.title})`,
      indicator: ind.threshold,
      severity: sev,
      date: nowIstDate(),
      changeNote: `Promoted from Analysis Engine indicator [${ind.polarity}]. Reading: ${ind.currentReading}`,
      acknowledged: false,
      category: ind.domain,
      status: ind.status === 'Triggered' ? 'Escalated' : 'Open',
      sourceReported: `Analysis Engine · ${inv.title}`,
      sourceReliability: 'B',
    };
    handleAddAlert(newAlert);
    const updatedInv: IntelligenceInvestigation = {
      ...inv,
      indicators: inv.indicators.map((item) =>
        item.id === ind.id ? { ...item, promotedAlertId: `promoted-${Date.now()}` } : item
      ),
      updatedAt: nowIstLabel(),
    };
    handleSaveInvestigation(updatedInv);
    notify(`Promoted "${ind.title}" to Early Warning Board.`);
  };

  const handleSyncCausalToGraph = (
    nodes: CausalNode[],
    edges: CausalEdge[],
    inv: IntelligenceInvestigation
  ) => {
    const targetCaseId = inv.caseId || activeCase?.id || state.cases[0]?.id || '';
    const existingNames = new Map(
      state.entities.map((e) => [e.name.trim().toLowerCase(), e.id])
    );
    const nodeToEntityId = new Map<string, string>();
    const newEntities: Array<{ name: string }> = [];

    for (const node of nodes) {
      const key = node.label.trim().toLowerCase();
      const existingId = existingNames.get(key);
      if (existingId) {
        nodeToEntityId.set(node.id, existingId);
      } else {
        newEntities.push({ name: node.label });
      }
    }

    if (newEntities.length > 0 || edges.length > 0) {
      runOrRequest(
        {
          actionType: 'edit',
          entityType: 'Knowledge Graph',
          targetLabel: inv.title,
          summary: `Sync ${nodes.length} causal nodes and ${edges.length} directed causal edges into Knowledge Graph.`,
          operation: 'syncCausalGraph',
          payload: { targetCaseId, nodes, edges, invTitle: inv.title },
        },
        () => execSyncCausalToGraph(targetCaseId, nodes, edges, inv.title)
      );
    }
  };

  const handleOpenReportForInvestigation = (invId: string) => {
    setSelectedInvestigationId(invId);
    setReportFocusRequest({
      reportType: 'Intelligence Assessment (Analysis Engine)',
      investigationId: invId,
      nonce: Date.now(),
    });
    handleNavigate('reports');
  };

  const handleAddBacktest = (record: Omit<ForecastBacktestRecord, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Forecast Backtest',
        targetLabel: record.question,
        summary: `Log forecast "${record.question}" at ${record.predictedPct}%.`,
        operation: 'addBacktest',
        payload: { record },
      },
      () => execAddBacktest(record)
    );
  };

  const handleResolveBacktest = (
    id: string,
    outcome: ForecastBacktestOutcome,
    actualNotes?: string
  ) => {
    const target = (state.forecastBacktests ?? []).find((r) => r.id === id);
    runOrRequest(
      {
        actionType: 'edit',
        entityType: 'Forecast Backtest',
        targetLabel: target?.question || id,
        summary: `Resolve forecast "${target?.question || id}" as ${outcome}.`,
        operation: 'resolveBacktest',
        payload: { id, outcome, actualNotes },
      },
      () => execResolveBacktest(id, outcome, actualNotes)
    );
  };

  const handleDeleteBacktest = (id: string) => {
    const target = (state.forecastBacktests ?? []).find((r) => r.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Forecast Backtest',
        targetLabel: target?.question || id,
        summary: `Delete forecast backtest "${target?.question || id}".`,
        operation: 'deleteBacktest',
        payload: { id },
      },
      () => execDeleteBacktest(id)
    );
  };

  const handleAddPin = (pin: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Map Pin',
        targetLabel: pin.title,
        summary: `Add ${pin.category} pin "${pin.title}" (${pin.lat.toFixed(3)}, ${pin.lng.toFixed(3)}).`,
        operation: 'addPin',
        payload: { pin },
      },
      () => execAddPin(pin)
    );
  };

  const handleDeletePin = (pinId: string) => {
    const target = state.pins.find((p) => p.id === pinId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Map Pin',
        targetLabel: target?.title || pinId,
        summary: `Delete map pin "${target?.title || pinId}".`,
        operation: 'deletePin',
        payload: { pinId },
      },
      () => execDeletePin(pinId)
    );
  };

  const handleAddOverlay = (overlay: Omit<MapOverlay, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Map Overlay',
        targetLabel: overlay.title,
        summary: `Add ${overlay.type} overlay "${overlay.title}".`,
        operation: 'addOverlay',
        payload: { overlay },
      },
      () => execAddOverlay(overlay)
    );
  };

  const handleDeleteOverlay = (overlayId: string) => {
    const target = state.overlays.find((o) => o.id === overlayId);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Map Overlay',
        targetLabel: target?.title || overlayId,
        summary: `Delete map overlay "${target?.title || overlayId}".`,
        operation: 'deleteOverlay',
        payload: { overlayId },
      },
      () => execDeleteOverlay(overlayId)
    );
  };

  const handleAddSource = (src: Omit<HumintSource, 'id' | 'handlerId'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'HUMINT Source',
        targetLabel: src.codename,
        summary: `Add source ${src.codename} (${src.reliability}${src.credibility}).`,
        operation: 'addSource',
        payload: { src },
      },
      () => execAddSource(src)
    );
  };

  const handleDeleteSource = (id: string) => {
    const target = state.humintSources.find((s) => s.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'HUMINT Source',
        targetLabel: target?.codename || id,
        summary: `Delete HUMINT source "${target?.codename || id}".`,
        operation: 'deleteSource',
        payload: { id },
      },
      () => execDeleteSource(id)
    );
  };

  const handleAddEntity = (entity: Omit<IntelEntity, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Graph Entity',
        targetLabel: entity.name,
        summary: `Add ${entity.type} entity "${entity.name}".`,
        operation: 'addEntity',
        payload: { entity },
      },
      () => execAddEntity(entity)
    );
  };

  const handleDeleteEntity = (id: string) => {
    const target = state.entities.find((e) => e.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Graph Entity',
        targetLabel: target?.name || id,
        summary: `Delete entity "${target?.name || id}" and linked edges.`,
        operation: 'deleteEntity',
        payload: { id },
      },
      () => execDeleteEntity(id)
    );
  };

  const handleAddLink = (link: Omit<EntityLink, 'id'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'Graph Link',
        targetLabel: link.relationship,
        summary: `Add relationship link "${link.relationship}".`,
        operation: 'addLink',
        payload: { link },
      },
      () => execAddLink(link)
    );
  };

  const handleDeleteLink = (id: string) => {
    const target = state.links.find((l) => l.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Graph Link',
        targetLabel: target?.relationship || id,
        summary: `Delete relationship link "${target?.relationship || id}".`,
        operation: 'deleteLink',
        payload: { id },
      },
      () => execDeleteLink(id)
    );
  };

  const handleSaveDispatch = (dispatch: Omit<NewsDispatch, 'id' | 'savedById'>) => {
    runOrRequest(
      {
        actionType: 'add',
        entityType: 'News Dispatch',
        targetLabel: dispatch.query,
        summary: `Save news dispatch "${dispatch.query}" (${dispatch.region}).`,
        operation: 'saveDispatch',
        payload: { dispatch },
      },
      () => execSaveDispatch(dispatch)
    );
  };

  const handleDeleteDispatch = (id: string) => {
    const target = state.newsDispatches.find((d) => d.id === id);
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'News Dispatch',
        targetLabel: target?.query || id,
        summary: `Delete saved dispatch "${target?.query || id}".`,
        operation: 'deleteDispatch',
        payload: { id },
      },
      () => execDeleteDispatch(id)
    );
  };

  const handleSaveClubMember = (
    member: Omit<ClubMemberRecord, 'id' | 'joinedAtIso' | 'lastActiveIso' | 'initials'> & { id?: string }
  ) => {
    const isEdit = Boolean(member.id && (state.clubMembers ?? []).some((m) => m.id === member.id));
    runOrRequest(
      {
        actionType: isEdit ? 'edit' : 'add',
        entityType: 'Club Member',
        targetLabel: member.displayName,
        summary: `${isEdit ? 'Update' : 'Add'} Club member ${member.displayName} — ${member.designation} (${member.clubTier}).`,
        operation: 'saveClubMember',
        payload: { member },
      },
      () => execSaveClubMember(member)
    );
  };

  const handleDeleteClubMember = (memberId: string, displayName: string, isLiveCloud: boolean) => {
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Club Member',
        targetLabel: displayName,
        summary: `Remove "${displayName}" from Users & Owner Club.`,
        operation: 'deleteClubMember',
        payload: { memberId, isLiveCloud },
      },
      () => execDeleteClubMember(memberId, isLiveCloud)
    );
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
      `meridian-desk-backup-${nowIstDate()}.json`,
      JSON.stringify(state, null, 2),
      'application/json;charset=utf-8'
    );
    notify('Downloaded full workspace backup (.json).');
  };

  const handleImportBackup = (rawJson: string) => {
    if (!isOwnerUser(user)) {
      notify(
        `Only ${OWNER_DISPLAY_NAME} (${OWNER_EMAIL}) can restore full workspace backups.`
      );
      return;
    }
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
    runOrRequest(
      {
        actionType: 'delete',
        entityType: 'Workspace',
        targetLabel: 'Reset to Defaults',
        summary: 'Reset the entire workspace back to default sample dossiers and cases.',
        operation: 'resetWorkspace',
        payload: {},
      },
      () => {
        const fresh = resetWorkspaceState();
        setState(fresh);
        notify('Workspace reset to default sample dossiers and cases.');
      }
    );
  };

  // --- Owner approval execution ---
  const applyApprovedOperation = (req: ChangeRequestRecord) => {
    const p = parseRequestPayload(req.payloadJson);
    switch (req.operation) {
      case 'createCase':
        execCreateCase(
          String(p.title ?? 'Untitled Case'),
          String(p.region ?? 'Global'),
          (p.priority as CasePriority) ?? 'Routine',
          String(p.summary ?? '')
        );
        break;
      case 'updateCaseStatus':
        execUpdateCaseStatus(String(p.caseId ?? ''), (p.status as CaseStatus) ?? 'Active');
        break;
      case 'addCaseNote':
        execAddCaseNote(
          String(p.caseId ?? ''),
          (p.category as CaseNote['category']) ?? 'Field Note',
          String(p.text ?? '')
        );
        break;
      case 'deleteCaseNote':
        execDeleteCaseNote(String(p.caseId ?? ''), String(p.noteId ?? ''));
        break;
      case 'deleteCase':
        execDeleteCase(String(p.caseId ?? ''));
        break;
      case 'addCountry':
        if (p.data && typeof p.data === 'object') {
          execAddCountry(
            p.data as {
              name: string;
              isoCode: string;
              region: string;
              capital: string;
              lat: number;
              lng: number;
              overview: string;
            }
          );
        }
        break;
      case 'updateCountry':
        if (p.patch && typeof p.patch === 'object') {
          execUpdateCountry(String(p.id ?? ''), p.patch as Partial<CountryProfile>);
        }
        break;
      case 'deleteCountry':
        execDeleteCountry(String(p.countryId ?? ''));
        break;
      case 'updateParameter':
        if (p.patch && typeof p.patch === 'object') {
          execUpdateParameter(
            String(p.countryId ?? ''),
            p.key as CountryParameterKey,
            p.patch as { notes?: string; evidenceClass?: EvidenceClass; sources?: string }
          );
        }
        break;
      case 'addIndicator':
        if (p.ind && typeof p.ind === 'object') {
          execAddIndicator(String(p.countryId ?? ''), p.ind as Omit<StatisticalIndicator, 'id'>);
        }
        break;
      case 'mergeLiveIndicators':
        if (Array.isArray(p.inds)) {
          execMergeLiveIndicators(
            String(p.countryId ?? ''),
            p.inds as Array<Omit<StatisticalIndicator, 'id'>>
          );
        }
        break;
      case 'deleteIndicator':
        execDeleteIndicator(String(p.countryId ?? ''), String(p.indId ?? ''));
        break;
      case 'addResearchItem':
        if (p.item && typeof p.item === 'object') {
          execAddResearchItem(p.item as Omit<ResearchItem, 'id' | 'createdAt' | 'updatedAt'>);
        }
        break;
      case 'deleteResearchItem':
        execDeleteResearchItem(String(p.id ?? ''));
        break;
      case 'addTimelineEvent':
        if (p.ev && typeof p.ev === 'object') {
          execAddTimelineEvent(p.ev as Omit<TimelineEvent, 'id'>);
        }
        break;
      case 'deleteTimelineEvent':
        execDeleteTimelineEvent(String(p.id ?? ''));
        break;
      case 'ackAlert':
        execAckAlert(String(p.alertId ?? ''));
        break;
      case 'deleteAlert':
        execDeleteAlert(String(p.alertId ?? ''));
        break;
      case 'addAlert':
        if (p.alert && typeof p.alert === 'object') {
          execAddAlert(p.alert as Omit<IndicatorAlert, 'id'>);
        }
        break;
      case 'updateAlertStatus':
        execUpdateAlertStatus(String(p.alertId ?? ''), (String(p.status ?? 'Open') as WarningStatus));
        break;
      case 'saveReportVersion':
        if (p.version && typeof p.version === 'object') {
          execSaveReportVersion(p.version as Omit<ReportVersionRecord, 'id'>);
        }
        break;
      case 'updateReportVersionStatus':
        execUpdateReportVersionStatus(
          String(p.id ?? ''),
          String(p.status ?? 'Draft') as ReportReviewStatus,
          typeof p.note === 'string' ? p.note : undefined
        );
        break;
      case 'deleteReportVersion':
        execDeleteReportVersion(String(p.id ?? ''));
        break;
      case 'addObservation':
        if (p.obs && typeof p.obs === 'object') {
          execAddObservation(p.obs as Omit<HistoricalObservation, 'id'>);
        }
        break;
      case 'deleteObservation':
        execDeleteObservation(String(p.obsId ?? ''));
        break;
      case 'saveDirectorateRun':
        if (p.run && typeof p.run === 'object') {
          execSaveDirectorateRun(p.run as Omit<DirectorateRunRecord, 'id'>);
        }
        break;
      case 'deleteDirectorateRun':
        execDeleteDirectorateRun(String(p.runId ?? ''));
        break;
      case 'toggleTask':
        execToggleTask(String(p.taskId ?? ''));
        break;
      case 'addTask':
        execAddTask(String(p.title ?? ''), String(p.dueDate ?? '2026-12-31'));
        break;
      case 'deleteTask':
        execDeleteTask(String(p.taskId ?? ''));
        break;
      case 'updateSwot':
        if (p.board && typeof p.board === 'object') {
          execUpdateSwot(String(p.countryId ?? ''), p.board as SwotBoard);
        }
        break;
      case 'updatePestle':
        if (p.board && typeof p.board === 'object') {
          execUpdatePestle(String(p.countryId ?? ''), p.board as PestleBoard);
        }
        break;
      case 'addRisk':
        if (p.item && typeof p.item === 'object') {
          execAddRisk(p.item as Omit<RiskDependencyItem, 'id'>);
        }
        break;
      case 'deleteRisk':
        execDeleteRisk(String(p.id ?? ''));
        break;
      case 'addScenario':
        if (p.item && typeof p.item === 'object') {
          execAddScenario(p.item as Omit<ScenarioModel, 'id'>);
        }
        break;
      case 'deleteScenario':
        execDeleteScenario(String(p.id ?? ''));
        break;
      case 'updateCriterionWeight':
        execUpdateCriterionWeight(String(p.id ?? ''), Number(p.weight) || 0);
        break;
      case 'updateFrameworkScore':
        execUpdateFrameworkScore(
          String(p.countryId ?? ''),
          String(p.criterionId ?? ''),
          Number(p.score) || 0
        );
        break;
      case 'addCriterion':
        execAddCriterion(String(p.label ?? ''), Number(p.weight) || 10);
        break;
      case 'deleteCriterion':
        execDeleteCriterion(String(p.criterionId ?? ''));
        break;
      case 'addPin':
        if (p.pin && typeof p.pin === 'object') {
          execAddPin(p.pin as Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>);
        }
        break;
      case 'deletePin':
        execDeletePin(String(p.pinId ?? ''));
        break;
      case 'addOverlay':
        if (p.overlay && typeof p.overlay === 'object') {
          execAddOverlay(p.overlay as Omit<MapOverlay, 'id'>);
        }
        break;
      case 'deleteOverlay':
        execDeleteOverlay(String(p.overlayId ?? ''));
        break;
      case 'addSource':
        if (p.src && typeof p.src === 'object') {
          execAddSource(p.src as Omit<HumintSource, 'id' | 'handlerId'>);
        }
        break;
      case 'deleteSource':
        execDeleteSource(String(p.id ?? ''));
        break;
      case 'addEntity':
        if (p.entity && typeof p.entity === 'object') {
          execAddEntity(p.entity as Omit<IntelEntity, 'id'>);
        }
        break;
      case 'deleteEntity':
        execDeleteEntity(String(p.id ?? ''));
        break;
      case 'addLink':
        if (p.link && typeof p.link === 'object') {
          execAddLink(p.link as Omit<EntityLink, 'id'>);
        }
        break;
      case 'deleteLink':
        execDeleteLink(String(p.id ?? ''));
        break;
      case 'saveDispatch':
        if (p.dispatch && typeof p.dispatch === 'object') {
          execSaveDispatch(p.dispatch as Omit<NewsDispatch, 'id' | 'savedById'>);
        }
        break;
      case 'deleteDispatch':
        execDeleteDispatch(String(p.id ?? ''));
        break;
      case 'saveClubMember':
        if (p.member && typeof p.member === 'object') {
          execSaveClubMember(
            p.member as Omit<ClubMemberRecord, 'id' | 'joinedAtIso' | 'lastActiveIso' | 'initials'> & {
              id?: string;
            }
          );
        }
        break;
      case 'deleteClubMember':
        execDeleteClubMember(String(p.memberId ?? ''), Boolean(p.isLiveCloud));
        break;
      case 'saveAchMatrix':
        if (p.matrix && typeof p.matrix === 'object') {
          execSaveAchMatrix(p.matrix as AchMatrix);
        }
        break;
      case 'deleteAchMatrix':
        execDeleteAchMatrix(String(p.id ?? ''));
        break;
      case 'saveConclusion':
        if (p.conclusion && typeof p.conclusion === 'object') {
          execSaveConclusion(p.conclusion as EvidenceConclusion);
        }
        break;
      case 'deleteConclusion':
        execDeleteConclusion(String(p.id ?? ''));
        break;
      case 'saveInvestigation':
        if (p.inv && typeof p.inv === 'object') {
          execSaveInvestigation(p.inv as IntelligenceInvestigation);
        }
        break;
      case 'deleteInvestigation':
        execDeleteInvestigation(String(p.id ?? ''));
        break;
      case 'syncCausalGraph':
        if (Array.isArray(p.nodes) && Array.isArray(p.edges)) {
          execSyncCausalToGraph(
            String(p.targetCaseId ?? ''),
            p.nodes as CausalNode[],
            p.edges as CausalEdge[],
            String(p.invTitle ?? 'Analysis Engine')
          );
        }
        break;
      case 'addBacktest':
        if (p.record && typeof p.record === 'object') {
          execAddBacktest(p.record as Omit<ForecastBacktestRecord, 'id'>);
        }
        break;
      case 'resolveBacktest':
        execResolveBacktest(
          String(p.id ?? ''),
          (p.outcome as ForecastBacktestOutcome) ?? 'Occurred',
          typeof p.actualNotes === 'string' ? p.actualNotes : undefined
        );
        break;
      case 'deleteBacktest':
        execDeleteBacktest(String(p.id ?? ''));
        break;
      case 'resetWorkspace':
        setState(resetWorkspaceState());
        break;
      default:
        break;
    }
  };

  const handleApproveRequest = async (req: ChangeRequestRecord, note: string) => {
    if (!user || !isOwnerUser(user)) return;
    try {
      await decideChangeRequest(user, req.id, 'approved', note);
      applyApprovedOperation(req);
      setState((prev) => ({
        ...prev,
        auditLog: prependAudit(
          prev,
          `Approved ${req.actionType.toUpperCase()}`,
          req.targetLabel,
          `Owner ${OWNER_EMAIL} approved request from ${req.requesterName} (${req.requesterEmail}).`
        ),
      }));
      notify(`Approved and applied ${req.actionType.toUpperCase()} on ${req.targetLabel}.`);
      recordClubActivity(
        `Approved ${req.actionType.toUpperCase()}`,
        req.targetLabel,
        `${OWNER_DISPLAY_NAME} approved ${req.requesterName}'s request`,
        'Owner Approvals'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to approve request.');
    }
  };

  const handleRejectRequest = async (req: ChangeRequestRecord, note: string) => {
    if (!user || !isOwnerUser(user)) return;
    try {
      await decideChangeRequest(user, req.id, 'rejected', note);
      setState((prev) => ({
        ...prev,
        auditLog: prependAudit(
          prev,
          `Rejected ${req.actionType.toUpperCase()}`,
          req.targetLabel,
          `Owner ${OWNER_EMAIL} rejected request from ${req.requesterName} (${req.requesterEmail}).`
        ),
      }));
      notify(`Rejected ${req.actionType.toUpperCase()} request from ${req.requesterName}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to reject request.');
    }
  };

  const handleDeleteApprovalRequest = async (req: ChangeRequestRecord) => {
    try {
      await deleteChangeRequest(req.id);
      notify('Removed approval request.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to remove request.');
    }
  };

  return (
    <div className="print-shell h-[100dvh] flex flex-col overflow-hidden bg-[#F6F7F8]">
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
          pendingApprovalCount={pendingApprovalCount}
          activeWarningCount={state.alerts.filter((a) => a.status !== 'Resolved' && (a.severity === 'High' || a.status === 'Escalated')).length}
          isOwner={isOwner}
          ownerEmail={OWNER_EMAIL}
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
                onAppleSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithApple();
                      notify(`Signed in with Apple as ${signedUser.displayName || signedUser.email || 'Analyst'}. Cloud sync active.`);
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Apple Sign-In cancelled or blocked.');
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
                      setLastSyncedLabel(nowIstClock(false));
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
                      setLastSyncedLabel(nowIstClock(false));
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

          {isOwner && pendingApprovalCount > 0 && activeSection !== 'approvals' && (
            <div className="no-print bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" />
                <span className="truncate">
                  <strong>{pendingApprovalCount}</strong> permission{' '}
                  {pendingApprovalCount === 1 ? 'request' : 'requests'} waiting for your approval (
                  {OWNER_DISPLAY_NAME}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleNavigate('approvals')}
                className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap shrink-0"
              >
                Review Requests
              </button>
            </div>
          )}

          {!isOwner && submittedBanner && (
            <div className="no-print bg-teal-50 border-b border-teal-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0A3642] shrink-0">
              <span className="min-w-0">
                Sent <strong>{submittedBanner.actionType.toUpperCase()}</strong> request for{' '}
                <strong>{submittedBanner.entityType}</strong> ({submittedBanner.targetLabel}) to{' '}
                <span className="font-mono">{OWNER_EMAIL}</span>.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {user && (
                  <a
                    href={buildOwnerMailtoUrl({
                      requesterName: user.displayName || user.email || 'Collaborator',
                      requesterEmail: user.email || '',
                      actionType: submittedBanner.actionType,
                      entityType: submittedBanner.entityType,
                      targetLabel: submittedBanner.targetLabel,
                      summary: submittedBanner.summary,
                    })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] font-medium"
                  >
                    <Mail className="h-3 w-3" />
                    Email Owner
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleNavigate('approvals')}
                  className="px-2.5 py-1 rounded bg-[#0F4C5C] text-white font-medium"
                >
                  Track
                </button>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => setSubmittedBanner(null)}
                  className="p-1 text-slate-500 hover:text-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          <main className="flex-1 min-h-0 overflow-y-auto desk-scroll pb-[env(safe-area-inset-bottom)]">
            {activeSection === 'overview' && (
              <OverviewView
                state={state}
                onNavigate={handleNavigate}
                onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
                onSelectCountry={(id) => setState((prev) => ({ ...prev, activeCountryId: id }))}
                onJumpToMap={handleJumpToMap}
                onOpenSearch={() => setCommandPaletteOpen(true)}
                onSelectInvestigation={setSelectedInvestigationId}
                onOpenReportForInvestigation={handleOpenReportForInvestigation}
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
                alerts={state.alerts}
                pins={state.pins}
                onSelectCountry={(id) => setState((prev) => ({ ...prev, activeCountryId: id }))}
                onAddCountry={handleAddCountry}
                onUpdateCountry={handleUpdateCountry}
                onUpdateParameter={handleUpdateParameter}
                onAddIndicator={handleAddIndicator}
                onMergeLiveIndicators={handleMergeLiveIndicators}
                onDeleteIndicator={handleDeleteIndicator}
                onDeleteCountry={handleDeleteCountry}
                onJumpToMap={handleJumpToMap}
                onLaunchInvestigation={handleLaunchInvestigationForCountry}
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
                onSendToInvestigation={(item) =>
                  handleSendEvidenceToInvestigation(normalizeResearchToEvidence(item))
                }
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
                  entities={state.entities}
                  links={state.links}
                  historicalObservations={state.historicalObservations ?? []}
                  apiKeyAvailable={Boolean(MAPS_API_KEY)}
                  quotaExceeded={quotaExceeded}
                  canEditDirectly={isOwnerUser(user)}
                  focusRequest={mapFocusRequest}
                  onAddPin={handleAddPin}
                  onDeletePin={handleDeletePin}
                  onAddOverlay={handleAddOverlay}
                  onDeleteOverlay={handleDeleteOverlay}
                  onAddEntity={handleAddEntity}
                  onDeleteEntity={handleDeleteEntity}
                  onUpdateEntityCoords={handleUpdateEntityCoords}
                  onAddLink={handleAddLink}
                  onDeleteLink={handleDeleteLink}
                  onAddObservation={handleAddObservation}
                  onDeleteObservation={handleDeleteObservation}
                  onSelectCase={(id) => setState((prev) => ({ ...prev, activeCaseId: id }))}
                  onOpenComms={handleOpenComms}
                  onNotify={notify}
                />
              </APIProvider>
            )}

            {activeSection === 'gods-eye' && <GodsEyeView onNotify={notify} />}

            {activeSection === 'analysis' && (
              <AnalysisLabView
                activeTab={labTab}
                onTabChange={setLabTab}
                countries={state.countries}
                cases={state.cases}
                researchItems={state.researchItems}
                humintSources={state.humintSources}
                alerts={state.alerts}
                pins={state.pins}
                newsDispatches={state.newsDispatches}
                timelineEvents={state.timelineEvents}
                swotByCountry={state.swotByCountry}
                pestleByCountry={state.pestleByCountry}
                riskDependencies={state.riskDependencies}
                scenarios={state.scenarios}
                frameworkCriteria={state.frameworkCriteria}
                frameworkScores={state.frameworkScores}
                achMatrices={state.achMatrices ?? []}
                conclusions={state.conclusions ?? []}
                forecastBacktests={state.forecastBacktests ?? []}
                investigations={state.investigations ?? []}
                selectedInvestigationId={selectedInvestigationId}
                onSelectInvestigation={setSelectedInvestigationId}
                onSaveInvestigation={handleSaveInvestigation}
                onDeleteInvestigation={handleDeleteInvestigation}
                onPromoteIndicatorToAlert={handlePromoteIndicatorToAlert}
                onSyncCausalToGraph={handleSyncCausalToGraph}
                onOpenReportForInvestigation={handleOpenReportForInvestigation}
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
                onSaveAchMatrix={handleSaveAchMatrix}
                onDeleteAchMatrix={handleDeleteAchMatrix}
                onSaveConclusion={handleSaveConclusion}
                onDeleteConclusion={handleDeleteConclusion}
                onAddBacktest={handleAddBacktest}
                onResolveBacktest={handleResolveBacktest}
                onDeleteBacktest={handleDeleteBacktest}
                currentReviewerLabel={isOwner ? OWNER_DISPLAY_NAME : (user?.displayName || user?.email || 'Analyst')}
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
                key={reportFocusRequest?.nonce ?? 0}
                state={state}
                initialReportType={reportFocusRequest?.reportType}
                initialInvestigationId={reportFocusRequest?.investigationId}
                onOpenComms={handleOpenComms}
                onNotify={notify}
                onSaveVersion={handleSaveReportVersion}
                onUpdateVersionStatus={handleUpdateReportVersionStatus}
                onDeleteVersion={handleDeleteReportVersion}
                isOwner={isOwner}
                currentUserLabel={isOwner ? OWNER_DISPLAY_NAME : (user?.displayName || user?.email || 'Analyst')}
              />
            )}

            {activeSection === 'warnings' && (
              <EarlyWarningView
                alerts={state.alerts}
                countries={state.countries}
                onAddAlert={handleAddAlert}
                onUpdateAlertStatus={handleUpdateAlertStatus}
                onDeleteAlert={handleDeleteAlert}
                onSelectCountry={(id) => {
                  setState((prev) => ({ ...prev, activeCountryId: id }));
                  handleNavigate('countries');
                }}
                onNotify={notify}
              />
            )}

            {activeSection === 'directorate' && (
              <AiDirectorateView
                state={state}
                onSaveRun={handleSaveDirectorateRun}
                onDeleteRun={handleDeleteDirectorateRun}
                onFeedOutputToInvestigation={(run) =>
                  handleSendEvidenceToInvestigation({
                    id: `ev-dir-${run.id}`,
                    sourceOriginId: run.id,
                    originModule: 'Custom Public Source',
                    title: `${run.roleLabel}: ${run.question.slice(0, 65)}`,
                    summary: run.summary,
                    classification: 'Analytical inference',
                    source: `AI Directorate (${run.roleLabel})`,
                    dateStr: nowIstDate(),
                    author: `${run.roleLabel} AI Draft (Pending Human Verification)`,
                    reliability: 'D',
                    credibility: '4',
                    independentGroup: `AI-Directorate-${run.roleId}`,
                    missingProvenance: ['source', 'reliability'],
                    stance: 'Diagnostic / Neutral',
                    aiDraftMeta: {
                      isAiDraft: true,
                      aiModel: 'gemini-helium',
                      generatedAt: run.createdAt,
                      reviewStatus: 'Pending Human Review',
                    },
                  })
                }
                onNotify={notify}
              />
            )}

            {activeSection === 'intels' && (
              <IntelsHubView
                state={state}
                onNavigate={(sec) => handleNavigate(sec)}
                onOpenAnalysisEngine={() => handleNavigate('analysis', { labTab: 'engine' })}
                onFeedDispatchToInvestigation={(dispatch) =>
                  handleSendEvidenceToInvestigation({
                    id: `ev-intl-${dispatch.date}`,
                    sourceOriginId: `intels-${dispatch.date}`,
                    originModule: 'Live News',
                    title: `Daily Fusion (${dispatch.date}): ${dispatch.headline}`,
                    summary: dispatch.executiveSummary,
                    classification: 'Analytical inference',
                    source: dispatch.liveFeedsUsed?.join(', ') || 'Intels Hub Fusion',
                    dateStr: dispatch.date,
                    author: 'Intels Hub AI Fusion Draft',
                    reliability: 'D',
                    credibility: '4',
                    independentGroup: `IntelsHub-${dispatch.date}`,
                    missingProvenance: ['author', 'reliability'],
                    stance: 'Diagnostic / Neutral',
                    aiDraftMeta: {
                      isAiDraft: true,
                      aiModel: 'gemini-helium',
                      generatedAt: dispatch.generatedAt,
                      reviewStatus: 'Pending Human Review',
                    },
                  })
                }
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
                onSendDispatchToInvestigation={(dispatch) =>
                  handleSendEvidenceToInvestigation(normalizeNewsToEvidence(dispatch))
                }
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
                onSendSourceToInvestigation={(src) =>
                  handleSendEvidenceToInvestigation(normalizeHumintToEvidence(src))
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
                user={user}
                fixedMode="video"
                context={{
                  ...commsContext,
                  roomLabel: commsContext.roomLabel || activeCase?.code || 'meridian-command',
                  initialTab: commsContext.initialTab || 'video',
                }}
                onClose={() => handleNavigate('overview')}
                onNotify={notify}
              />
            )}

            {activeSection === 'translate' && (
              <LiveCommsModal
                open
                embedded
                user={user}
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

            {activeSection === 'club' && (
              <UsersOwnerClubView
                state={state}
                user={user}
                cloudMembers={cloudMembers}
                cloudActivities={cloudActivities}
                changeRequests={changeRequests}
                onSaveMember={handleSaveClubMember}
                onUpdateCloudMember={async (memberId, patch) => {
                  if (!user) return;
                  await updateCloudClubMember(user, memberId, patch);
                  recordClubActivity(
                    'Updated Club Profile',
                    patch.displayName,
                    `${patch.designation} · ${patch.clubTier}`,
                    'Users & Owner Club'
                  );
                }}
                onDeleteMember={handleDeleteClubMember}
                onNavigateApprovals={() => handleNavigate('approvals')}
                onSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithGoogle();
                      notify(
                        isOwnerUser(signedUser)
                          ? `Welcome back, ${OWNER_DISPLAY_NAME}. Verified owner access active.`
                          : `Signed in as ${signedUser.displayName || signedUser.email}.`
                      );
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Google Sign-In cancelled or blocked.');
                    }
                  })();
                }}
                onAppleSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithApple();
                      notify(
                        isOwnerUser(signedUser)
                          ? `Welcome back, ${OWNER_DISPLAY_NAME}. Verified owner access active.`
                          : `Signed in with Apple as ${signedUser.displayName || signedUser.email || 'Analyst'}.`
                      );
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Apple Sign-In cancelled or blocked.');
                    }
                  })();
                }}
                onNotify={notify}
              />
            )}

            {activeSection === 'approvals' && (
              <ApprovalCenterView
                user={user}
                requests={changeRequests}
                onSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithGoogle();
                      notify(
                        isOwnerUser(signedUser)
                          ? `Welcome back, ${OWNER_DISPLAY_NAME}. Verified owner access active.`
                          : `Signed in as ${signedUser.displayName || signedUser.email}. Changes require owner approval.`
                      );
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Google Sign-In cancelled or blocked.');
                    }
                  })();
                }}
                onAppleSignIn={() => {
                  void (async () => {
                    try {
                      const signedUser = await signInWithApple();
                      notify(
                        isOwnerUser(signedUser)
                          ? `Welcome back, ${OWNER_DISPLAY_NAME}. Verified owner access active.`
                          : `Signed in with Apple as ${signedUser.displayName || signedUser.email || 'Analyst'}. Changes require owner approval.`
                      );
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Apple Sign-In cancelled or blocked.');
                    }
                  })();
                }}
                onApprove={handleApproveRequest}
                onReject={handleRejectRequest}
                onDeleteRequest={handleDeleteApprovalRequest}
              />
            )}

            {activeSection === 'guide' && (
              <AgentGuideView
                completedSteps={state.completedGuideSteps}
                workspaceState={state}
                accessRole={accessRole}
                onChangeAccessRole={(role) => {
                  if (!isOwnerUser(user) && role !== 'Viewer') {
                    notify(`Only ${OWNER_DISPLAY_NAME} (${OWNER_EMAIL}) has direct edit access.`);
                    return;
                  }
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
          className="no-print fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-50 bg-[#0F172A] text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg max-w-[calc(100vw-2rem)]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
