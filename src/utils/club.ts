import { AGENTS } from '../data/seedData';
import type {
  ClubActivityEntry,
  ClubMemberRecord,
  ClubMemberStatus,
  ClubTier,
  WorkspaceState,
} from '../types/intel';
import type { ChangeRequestRecord } from './governance';

export const CLUB_TIER_ORDER: Record<ClubTier, number> = {
  Owner: 0,
  'Senior Fellow': 1,
  Analyst: 2,
  Collaborator: 3,
};

export interface MemberMetrics {
  casesLed: number;
  notesLogged: number;
  pinsMapped: number;
  sourcesHandled: number;
  dispatchesSaved: number;
  auditActions: number;
  governanceRequests: number;
  totalActivityScore: number;
}

export interface EnrichedClubMember extends ClubMemberRecord {
  metrics: MemberMetrics;
  recentActivities: ClubActivityEntry[];
}

export const CLUB_LIMITS = {
  maxDisplayName: 120,
  maxDesignation: 120,
  maxUnit: 120,
  maxBio: 400,
  maxSpecialties: 8,
  maxSpecialtyLen: 40,
} as const;

export function makeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'MD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function normalizeSpecialties(raw: string[] | string): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  return [...new Set(arr.map((s) => s.trim().slice(0, CLUB_LIMITS.maxSpecialtyLen)).filter(Boolean))].slice(
    0,
    CLUB_LIMITS.maxSpecialties
  );
}

export function sanitizeClubMemberDraft(draft: {
  displayName: string;
  designation: string;
  unit: string;
  clubTier: ClubTier;
  statusBadge: ClubMemberStatus;
  bio: string;
  specialties: string[] | string;
}): {
  displayName: string;
  designation: string;
  unit: string;
  clubTier: ClubTier;
  statusBadge: ClubMemberStatus;
  bio: string;
  specialties: string[];
  initials: string;
} {
  const displayName =
    draft.displayName.trim().replace(/\s+/g, ' ').slice(0, CLUB_LIMITS.maxDisplayName) ||
    'Meridian Member';
  const designation =
    draft.designation.trim().replace(/\s+/g, ' ').slice(0, CLUB_LIMITS.maxDesignation) ||
    'Research Analyst';
  const unit =
    draft.unit.trim().replace(/\s+/g, ' ').slice(0, CLUB_LIMITS.maxUnit) ||
    'Strategic Research Desk';
  const clubTier: ClubTier =
    draft.clubTier === 'Owner' ||
    draft.clubTier === 'Senior Fellow' ||
    draft.clubTier === 'Analyst' ||
    draft.clubTier === 'Collaborator'
      ? draft.clubTier
      : 'Analyst';
  const statusBadge: ClubMemberStatus =
    draft.statusBadge === 'Active' ||
    draft.statusBadge === 'On Mission' ||
    draft.statusBadge === 'Offline'
      ? draft.statusBadge
      : 'Active';
  const bio = draft.bio.trim().slice(0, CLUB_LIMITS.maxBio);
  const specialties = normalizeSpecialties(draft.specialties);
  return {
    displayName,
    designation,
    unit,
    clubTier,
    statusBadge,
    bio,
    specialties,
    initials: makeInitials(displayName),
  };
}

export function buildDefaultClubMembers(): ClubMemberRecord[] {
  const baseMeta: Record<
    string,
    {
      designation: string;
      clubTier: ClubTier;
      statusBadge: ClubMemberStatus;
      bio: string;
      specialties: string[];
      joinedAtIso: string;
    }
  > = {
    'agent-elena': {
      designation: 'Founder, Owner & Principal Strategic Director',
      clubTier: 'Owner',
      statusBadge: 'Active',
      bio: 'Owner of Meridian Desk with final verification & approval authority over all dossier updates, case operations, and publications.',
      specialties: ['Strategic Warning', 'Governance', 'Maritime Security', 'Energy Geopolitics'],
      joinedAtIso: '2025-01-10T08:00:00Z',
    },
    'agent-marcus': {
      designation: 'Lead GEOINT & Satellite Imagery Fellow',
      clubTier: 'Senior Fellow',
      statusBadge: 'Active',
      bio: 'Oversees multi-layer GIS overlays, infrastructure chokepoints, and historical imagery change detection.',
      specialties: ['Multi-Layer GIS', 'Change Detection', 'Ports & Logistics'],
      joinedAtIso: '2025-03-14T10:30:00Z',
    },
    'agent-claire': {
      designation: 'Senior HUMINT & Regional Field Liaison',
      clubTier: 'Senior Fellow',
      statusBadge: 'On Mission',
      bio: 'Manages Admiralty source grading, corroborated field debriefs, and live regional open-source dispatches.',
      specialties: ['Admiralty A-F', 'HUMINT Debriefs', 'Diplomatic Analysis'],
      joinedAtIso: '2025-04-02T09:15:00Z',
    },
  };

  return AGENTS.map((agent) => {
    const meta = baseMeta[agent.id] ?? {
      designation: agent.role,
      clubTier: 'Analyst' as ClubTier,
      statusBadge: 'Active' as ClubMemberStatus,
      bio: `Desk member in ${agent.unit}.`,
      specialties: [agent.unit],
      joinedAtIso: '2026-01-01T00:00:00Z',
    };
    return {
      id: agent.id,
      displayName: agent.name,
      designation: meta.designation,
      unit: agent.unit,
      clubTier: meta.clubTier,
      statusBadge: meta.statusBadge,
      bio: meta.bio,
      specialties: meta.specialties,
      avatarUrl: agent.avatarUrl,
      initials: agent.initials,
      joinedAtIso: meta.joinedAtIso,
      lastActiveIso: '2026-12-26T00:00:00Z',
      isLiveAccount: agent.id === 'agent-elena',
    };
  });
}

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function extractWorkspaceActivities(
  state: WorkspaceState,
  cloudActivities: ClubActivityEntry[],
  changeRequests: ChangeRequestRecord[]
): ClubActivityEntry[] {
  const entries: ClubActivityEntry[] = [...cloudActivities];
  const agentMap = new Map(AGENTS.map((a) => [a.id, a]));

  for (const log of state.auditLog) {
    const ag = agentMap.get(log.actorId);
    entries.push({
      id: `ws-aud-${log.id}`,
      actorId: log.actorId,
      actorName: ag?.name || 'Meridian Analyst',
      actorDesignation: ag?.role || 'Desk Analyst',
      actionType: log.action,
      target: log.target,
      detail: log.detail,
      section: 'Audit Log',
      timestampIso: log.timestamp.includes('T') ? log.timestamp : `${log.timestamp.replace(' ', 'T')}Z`,
      source: 'workspace',
    });
  }

  for (const c of state.cases) {
    for (const n of c.notes) {
      const ag = agentMap.get(n.authorId);
      entries.push({
        id: `ws-note-${n.id}`,
        actorId: n.authorId,
        actorName: ag?.name || 'Meridian Analyst',
        actorDesignation: ag?.role || 'Field Officer',
        actionType: `${n.category}`,
        target: `${c.code} · ${c.title}`,
        detail: n.text.slice(0, 180),
        section: 'Cases',
        timestampIso: n.timestamp.includes('T') ? n.timestamp : `${n.timestamp.replace(' ', 'T')}Z`,
        source: 'workspace',
      });
    }
  }

  for (const d of state.newsDispatches.slice(0, 20)) {
    const ag = agentMap.get(d.savedById);
    entries.push({
      id: `ws-news-${d.id}`,
      actorId: d.savedById,
      actorName: ag?.name || 'Meridian Analyst',
      actorDesignation: ag?.role || 'OSINT Desk',
      actionType: 'Saved Live News Dispatch',
      target: d.query,
      detail: `${d.region} · ${d.focus}`,
      section: 'Live News',
      timestampIso: d.generatedAt.includes('T') ? d.generatedAt : `${d.generatedAt.replace(' ', 'T')}Z`,
      source: 'workspace',
    });
  }

  for (const req of changeRequests.slice(0, 40)) {
    entries.push({
      id: `gov-${req.id}`,
      actorId: req.requesterId,
      actorName: req.requesterName,
      actorDesignation: 'Club Collaborator',
      actionType: `Requested ${req.actionType.toUpperCase()} (${req.status})`,
      target: `${req.entityType}: ${req.targetLabel}`,
      detail: req.summary,
      section: 'Owner Approvals',
      timestampIso: req.createdAtIso,
      source: 'governance',
    });
  }

  // Deduplicate by id and sort newest first
  const seen = new Set<string>();
  const unique: ClubActivityEntry[] = [];
  for (const e of entries) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    unique.push(e);
  }
  return unique.sort((a, b) => b.timestampIso.localeCompare(a.timestampIso));
}

export function buildClubMemberCards(options: {
  state: WorkspaceState;
  cloudMembers: ClubMemberRecord[];
  cloudActivities: ClubActivityEntry[];
  changeRequests: ChangeRequestRecord[];
}): {
  members: EnrichedClubMember[];
  activities: ClubActivityEntry[];
} {
  const { state, cloudMembers, cloudActivities, changeRequests } = options;
  const defaults = buildDefaultClubMembers();
  const persistedCustom = state.clubMembers ?? [];

  // Merge priority: defaults -> persisted workspace roster -> live Firestore cloudMembers
  const byId = new Map<string, ClubMemberRecord>();
  const idByName = new Map<string, string>();

  const upsert = (rec: ClubMemberRecord) => {
    const norm = normalizeNameKey(rec.displayName);
    const matchKey =
      byId.has(rec.id)
        ? rec.id
        : rec.uid && byId.has(rec.uid)
        ? rec.uid
        : idByName.get(norm);

    if (matchKey && byId.has(matchKey)) {
      const prev = byId.get(matchKey)!;
      byId.set(matchKey, {
        ...prev,
        ...rec,
        id: matchKey,
        specialties: rec.specialties.length > 0 ? rec.specialties : prev.specialties,
        bio: rec.bio || prev.bio,
        avatarUrl: rec.avatarUrl || prev.avatarUrl,
      });
    } else {
      byId.set(rec.id, rec);
      idByName.set(norm, rec.id);
      if (rec.uid) byId.set(rec.uid, byId.get(rec.id)!);
    }
  };

  for (const d of defaults) upsert(d);
  for (const c of persistedCustom) upsert(c);
  for (const lm of cloudMembers) upsert(lm);

  // Deduplicate map entries where rec.uid aliased rec.id
  const uniqueMembers = new Map<string, ClubMemberRecord>();
  for (const rec of byId.values()) {
    uniqueMembers.set(rec.id, rec);
  }

  // Auto-surface any signed-in collaborators from approval requests if not already in cloudMembers
  for (const req of changeRequests) {
    const norm = normalizeNameKey(req.requesterName);
    if (!uniqueMembers.has(req.requesterId) && !idByName.has(norm)) {
      const newRec: ClubMemberRecord = {
        id: req.requesterId,
        uid: req.requesterId,
        displayName: req.requesterName,
        designation: 'Verified Desk Collaborator',
        unit: 'External Contributors',
        clubTier: 'Collaborator',
        statusBadge: 'Active',
        bio: 'Verified collaborator submitting desk updates for owner verification.',
        specialties: ['Collaborative Research'],
        initials: makeInitials(req.requesterName),
        lastAction: `${req.actionType.toUpperCase()} ${req.entityType}`,
        joinedAtIso: req.createdAtIso,
        lastActiveIso: req.updatedAtIso,
        isLiveAccount: true,
      };
      uniqueMembers.set(newRec.id, newRec);
      idByName.set(norm, newRec.id);
    }
  }

  const allActivities = extractWorkspaceActivities(state, cloudActivities, changeRequests);

  const enriched: EnrichedClubMember[] = [...uniqueMembers.values()].map((member) => {
    const nameKey = normalizeNameKey(member.displayName);
    const matchesActor = (actorId?: string, actorName?: string) =>
      (actorId && (actorId === member.id || (member.uid && actorId === member.uid))) ||
      (actorName && normalizeNameKey(actorName) === nameKey);

    const casesLed = state.cases.filter((c) => matchesActor(c.leadId)).length;
    const notesLogged = state.cases.reduce(
      (sum, c) => sum + c.notes.filter((n) => matchesActor(n.authorId)).length,
      0
    );
    const pinsMapped = state.pins.filter((p) => matchesActor(p.addedById)).length;
    const sourcesHandled = state.humintSources.filter((s) => matchesActor(s.handlerId)).length;
    const dispatchesSaved = state.newsDispatches.filter((d) => matchesActor(d.savedById)).length;
    const recentActivities = allActivities.filter((a) => matchesActor(a.actorId, a.actorName));
    const auditActions = recentActivities.filter((a) => a.source === 'workspace' || a.source === 'cloud').length;
    const governanceRequests = changeRequests.filter((r) => matchesActor(r.requesterId, r.requesterName)).length;

    const baseScore =
      casesLed * 5 +
      notesLogged * 3 +
      pinsMapped * 3 +
      sourcesHandled * 4 +
      dispatchesSaved * 2 +
      auditActions +
      governanceRequests * 2 +
      (member.actionsCount ?? 0);

    const latestTs = recentActivities[0]?.timestampIso || member.lastActiveIso;

    return {
      ...member,
      lastActiveIso: latestTs,
      lastAction: recentActivities[0]?.actionType || member.lastAction,
      metrics: {
        casesLed,
        notesLogged,
        pinsMapped,
        sourcesHandled,
        dispatchesSaved,
        auditActions,
        governanceRequests,
        totalActivityScore: baseScore,
      },
      recentActivities: recentActivities.slice(0, 12),
    };
  });

  return {
    members: sortClubMembers(enriched, 'tier'),
    activities: allActivities,
  };
}

export function sortClubMembers<T extends EnrichedClubMember>(
  members: T[],
  mode: 'tier' | 'activity' | 'recent'
): T[] {
  return [...members].sort((a, b) => {
    if (mode === 'activity') {
      const diff = b.metrics.totalActivityScore - a.metrics.totalActivityScore;
      if (diff !== 0) return diff;
    } else if (mode === 'recent') {
      const diff = b.lastActiveIso.localeCompare(a.lastActiveIso);
      if (diff !== 0) return diff;
    }
    const tierDiff = CLUB_TIER_ORDER[a.clubTier] - CLUB_TIER_ORDER[b.clubTier];
    if (tierDiff !== 0) return tierDiff;
    return b.metrics.totalActivityScore - a.metrics.totalActivityScore;
  });
}

export function filterClubMembers<T extends EnrichedClubMember>(
  members: T[],
  query: string,
  tierFilter: ClubTier | 'All'
): T[] {
  const q = query.trim().toLowerCase();
  return members.filter((m) => {
    if (tierFilter !== 'All' && m.clubTier !== tierFilter) return false;
    if (!q) return true;
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.designation.toLowerCase().includes(q) ||
      m.unit.toLowerCase().includes(q) ||
      m.specialties.some((s) => s.toLowerCase().includes(q))
    );
  });
}
