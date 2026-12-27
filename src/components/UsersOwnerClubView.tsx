import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Clock,
  Crown,
  Edit3,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AppleBrandIcon, GoogleBrandIcon } from './AuthBrandIcons';
import type { User } from 'firebase/auth';
import type {
  ClubMemberRecord,
  ClubMemberStatus,
  ClubTier,
  WorkspaceState,
} from '../types/intel';
import type { ChangeRequestRecord } from '../utils/governance';
import { isOwnerUser, OWNER_DISPLAY_NAME, OWNER_EMAIL } from '../utils/governance';
import {
  buildClubMemberCards,
  filterClubMembers,
  sanitizeClubMemberDraft,
  sortClubMembers,
  type EnrichedClubMember,
} from '../utils/club';
import type { ClubActivityEntry } from '../types/intel';
import { formatIstDate, formatIstDateTime } from '../utils/time';
import { AiAutofillBar } from './AiAutofillBar';

interface UsersOwnerClubViewProps {
  state: WorkspaceState;
  user: User | null;
  cloudMembers: ClubMemberRecord[];
  cloudActivities: ClubActivityEntry[];
  changeRequests: ChangeRequestRecord[];
  onSaveMember: (member: Omit<ClubMemberRecord, 'id' | 'joinedAtIso' | 'lastActiveIso' | 'initials'> & { id?: string }) => void;
  onUpdateCloudMember?: (
    memberId: string,
    patch: {
      displayName: string;
      designation: string;
      unit: string;
      clubTier: ClubTier;
      statusBadge: ClubMemberStatus;
      bio: string;
      specialties: string[];
    }
  ) => Promise<void>;
  onDeleteMember: (memberId: string, displayName: string, isLiveCloud: boolean) => void;
  onNavigateApprovals: () => void;
  onSignIn: () => void;
  onAppleSignIn?: () => void;
  onNotify: (msg: string) => void;
}

const TIER_STYLES: Record<ClubTier, string> = {
  Owner: 'bg-amber-500/15 text-amber-800 border-amber-300',
  'Senior Fellow': 'bg-[#0F4C5C]/10 text-[#0F4C5C] border-[#0F4C5C]/30',
  Analyst: 'bg-slate-100 text-slate-800 border-slate-300',
  Collaborator: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const STATUS_DOT: Record<ClubMemberStatus, string> = {
  Active: 'bg-emerald-500',
  'On Mission': 'bg-amber-500',
  Offline: 'bg-slate-400',
};

const TIER_OPTIONS: ClubTier[] = ['Owner', 'Senior Fellow', 'Analyst', 'Collaborator'];
const STATUS_OPTIONS: ClubMemberStatus[] = ['Active', 'On Mission', 'Offline'];

export function UsersOwnerClubView({
  state,
  user,
  cloudMembers,
  cloudActivities,
  changeRequests,
  onSaveMember,
  onUpdateCloudMember,
  onDeleteMember,
  onNavigateApprovals,
  onSignIn,
  onAppleSignIn,
  onNotify,
}: UsersOwnerClubViewProps) {
  const isOwner = isOwnerUser(user);
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<ClubTier | 'All'>('All');
  const [sortMode, setSortMode] = useState<'tier' | 'activity' | 'recent'>('tier');
  const [activityScope, setActivityScope] = useState<'selected' | 'all'>('selected');

  const { members, activities } = useMemo(
    () =>
      buildClubMemberCards({
        state,
        cloudMembers,
        cloudActivities,
        changeRequests,
      }),
    [state, cloudMembers, cloudActivities, changeRequests]
  );

  const visibleMembers = useMemo(
    () => sortClubMembers(filterClubMembers(members, searchQuery, tierFilter), sortMode),
    [members, searchQuery, tierFilter, sortMode]
  );

  const [selectedId, setSelectedId] = useState<string>(() => members[0]?.id ?? 'agent-elena');
  const selectedMember: EnrichedClubMember | undefined =
    members.find((m) => m.id === selectedId) ?? visibleMembers[0] ?? members[0];

  const ownerMember = members.find((m) => m.clubTier === 'Owner') ?? members[0];

  // Add / Edit Member modal/inline drawer state
  const [editingMember, setEditingMember] = useState<EnrichedClubMember | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [formName, setFormName] = useState('');
  const [formDesignation, setFormDesignation] = useState('');
  const [formUnit, setFormUnit] = useState('');
  const [formTier, setFormTier] = useState<ClubTier>('Analyst');
  const [formStatus, setFormStatus] = useState<ClubMemberStatus>('Active');
  const [formBio, setFormBio] = useState('');
  const [formSpecialties, setFormSpecialties] = useState('');
  const [savingCloud, setSavingCloud] = useState(false);

  const openAddForm = () => {
    setEditingMember(null);
    setFormName('');
    setFormDesignation('Geopolitical Research Analyst');
    setFormUnit('Strategic Research Desk');
    setFormTier('Analyst');
    setFormStatus('Active');
    setFormBio('');
    setFormSpecialties('OSINT, Country Analysis');
    setShowAddForm(true);
  };

  const openEditForm = (m: EnrichedClubMember) => {
    setShowAddForm(false);
    setEditingMember(m);
    setFormName(m.displayName);
    setFormDesignation(m.designation);
    setFormUnit(m.unit);
    setFormTier(m.clubTier);
    setFormStatus(m.statusBadge);
    setFormBio(m.bio);
    setFormSpecialties(m.specialties.join(', '));
  };

  const closeForms = () => {
    setShowAddForm(false);
    setEditingMember(null);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeClubMemberDraft({
      displayName: formName,
      designation: formDesignation,
      unit: formUnit,
      clubTier: isOwner ? formTier : editingMember?.clubTier ?? 'Collaborator',
      statusBadge: formStatus,
      bio: formBio,
      specialties: formSpecialties,
    });

    const isSelfCloudUpdate =
      Boolean(editingMember?.uid) &&
      Boolean(user?.uid) &&
      editingMember?.uid === user?.uid;

    if (editingMember?.isLiveAccount && editingMember.uid && onUpdateCloudMember && (isOwner || isSelfCloudUpdate)) {
      setSavingCloud(true);
      try {
        await onUpdateCloudMember(editingMember.uid, {
          displayName: cleaned.displayName,
          designation: cleaned.designation,
          unit: cleaned.unit,
          clubTier: cleaned.clubTier,
          statusBadge: cleaned.statusBadge,
          bio: cleaned.bio,
          specialties: cleaned.specialties,
        });
        onNotify(`Updated live Club profile for ${cleaned.displayName}.`);
        closeForms();
        return;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Unable to update cloud Club profile.');
        return;
      } finally {
        setSavingCloud(false);
      }
    }

    onSaveMember({
      id: editingMember?.id,
      uid: editingMember?.uid,
      displayName: cleaned.displayName,
      designation: cleaned.designation,
      unit: cleaned.unit,
      clubTier: cleaned.clubTier,
      statusBadge: cleaned.statusBadge,
      bio: cleaned.bio,
      specialties: cleaned.specialties,
      avatarUrl: editingMember?.avatarUrl,
      lastAction: editingMember?.lastAction ?? 'Added to Users & Owner Club',
      actionsCount: editingMember?.actionsCount ?? 0,
      isLiveAccount: editingMember?.isLiveAccount,
    });
    closeForms();
  };

  const activeCount = members.filter((m) => m.statusBadge !== 'Offline').length;
  const totalActions = members.reduce((sum, m) => sum + m.metrics.totalActivityScore, 0);
  const pendingApprovals = changeRequests.filter((r) => r.status === 'pending').length;

  const displayedActivities =
    activityScope === 'all'
      ? activities.slice(0, 35)
      : selectedMember?.recentActivities ?? [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Owner Charter Banner */}
      <section className="rounded-xl bg-[#0B1220] border border-[#1E293B] p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4 min-w-0">
            <div className="relative shrink-0">
              {ownerMember?.avatarUrl ? (
                <img
                  src={ownerMember.avatarUrl}
                  alt={OWNER_DISPLAY_NAME}
                  className="h-14 w-14 rounded-xl object-cover border-2 border-amber-400/70"
                />
              ) : (
                <div className="h-14 w-14 rounded-xl bg-amber-500/20 border-2 border-amber-400/70 flex items-center justify-center font-display text-lg font-bold text-amber-300">
                  TD
                </div>
              )}
              <span
                className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full bg-amber-400 text-[#0B1220] flex items-center justify-center shadow"
                title="Verified Owner"
              >
                <Crown className="h-3.5 w-3.5" />
              </span>
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-400/15 border border-amber-400/40 text-amber-300 font-mono text-[10px] font-semibold uppercase tracking-wider">
                  Owner Charter
                </span>
                <h1 className="font-display text-xl font-bold tracking-tight text-white">
                  Users &amp; Owner Club
                </h1>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                Stewarded by <span className="font-semibold text-white">{ownerMember?.displayName || OWNER_DISPLAY_NAME}</span>{' '}
                — <span className="text-teal-300">{ownerMember?.designation}</span>. View every member&apos;s
                designation, unit, club tier, specialties, and live workspace activity.
                {isOwner && (
                  <span className="ml-2 font-mono text-xs text-amber-300">
                    ({OWNER_EMAIL} · Verified)
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!user ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onSignIn}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-colors border border-slate-200"
                >
                  <GoogleBrandIcon className="h-4 w-4 shrink-0" />
                  Google Sign In
                </button>
                {onAppleSignIn && (
                  <button
                    type="button"
                    onClick={onAppleSignIn}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-black hover:bg-slate-900 text-white text-xs font-semibold transition-colors border border-white/15"
                  >
                    <AppleBrandIcon className="h-4 w-4 shrink-0" />
                    Apple ID Sign In
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onNavigateApprovals}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-slate-100 transition-colors"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-300" />
                Approvals ({pendingApprovals})
              </button>
            )}
            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1220] text-xs font-semibold transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Member
            </button>
          </div>
        </div>
      </section>

      {/* KPI Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E6EA] rounded-xl p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-[#0F4C5C]" />
            Club Roster
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {members.length}
          </p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-xl p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Active / On Mission
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {activeCount}
          </p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-xl p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-[#0F4C5C]" />
            Total Activity Score
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {totalActions}
          </p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-xl p-4">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Award className="h-3.5 w-3.5 text-amber-600" />
            Recorded Events
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {activities.length}
          </p>
        </div>
      </div>

      {/* Add / Edit Member Drawer */}
      {(showAddForm || editingMember) && (
        <form
          onSubmit={(e) => void handleSubmitForm(e)}
          className="bg-white border border-[#0F4C5C]/30 rounded-xl p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#0F4C5C]" />
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {editingMember
                  ? `Edit Designation & Profile — ${editingMember.displayName}`
                  : 'Add Member to Users & Owner Club'}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeForms}
              aria-label="Close member form"
              className="p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <AiAutofillBar
            kind="club_member"
            placeholder="Describe role (e.g. Maritime choke-point fellow tracking Red Sea risk)..."
            seedPrompt={editingMember ? formDesignation : formName}
            onNotify={onNotify}
            onFill={(f) => {
              if (typeof f.displayName === 'string' && !editingMember) setFormName(f.displayName);
              if (typeof f.designation === 'string' && !(editingMember?.isLiveAccount && !isOwner)) {
                setFormDesignation(f.designation);
              }
              if (typeof f.unit === 'string') setFormUnit(f.unit);
              if (
                isOwner &&
                typeof f.clubTier === 'string' &&
                TIER_OPTIONS.includes(f.clubTier as ClubTier)
              ) {
                setFormTier(f.clubTier as ClubTier);
              }
              if (
                typeof f.statusBadge === 'string' &&
                STATUS_OPTIONS.includes(f.statusBadge as ClubMemberStatus)
              ) {
                setFormStatus(f.statusBadge as ClubMemberStatus);
              }
              if (typeof f.bio === 'string') setFormBio(f.bio);
              if (Array.isArray(f.specialties)) {
                setFormSpecialties(
                  f.specialties.filter((s): s is string => typeof s === 'string').join(', ')
                );
              }
            }}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Display Name</span>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Elena Rostova"
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Official Designation</span>
              <input
                type="text"
                required
                value={formDesignation}
                onChange={(e) => setFormDesignation(e.target.value)}
                placeholder="e.g. Maritime Energy Fellow"
                disabled={Boolean(editingMember?.isLiveAccount && !isOwner)}
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2 disabled:bg-slate-50"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Unit / Desk</span>
              <input
                type="text"
                required
                value={formUnit}
                onChange={(e) => setFormUnit(e.target.value)}
                placeholder="e.g. Strategic & Maritime Desk"
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Club Tier</span>
                <select
                  value={formTier}
                  onChange={(e) => setFormTier(e.target.value as ClubTier)}
                  disabled={!isOwner}
                  className="w-full text-xs border border-[#E2E6EA] rounded-md px-2 py-2.5 bg-white disabled:bg-slate-50"
                >
                  {TIER_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Status</span>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as ClubMemberStatus)}
                  className="w-full text-xs border border-[#E2E6EA] rounded-md px-2 py-2.5 bg-white"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Brief Charter / Bio</span>
              <input
                type="text"
                value={formBio}
                onChange={(e) => setFormBio(e.target.value)}
                placeholder="Areas of responsibility and analytical mandate..."
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Specialties (comma-separated)</span>
              <input
                type="text"
                value={formSpecialties}
                onChange={(e) => setFormSpecialties(e.target.value)}
                placeholder="e.g. Energy Grids, Trade Corridors, Admiralty A-F"
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {!isOwner && (
              <p className="text-[11px] text-amber-800">
                Changes to shared roster designations require approval from {OWNER_DISPLAY_NAME}.
              </p>
            )}
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={closeForms}
                className="px-3.5 py-2 rounded-md border border-[#E2E6EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCloud}
                className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-semibold"
              >
                {savingCloud ? 'Saving...' : editingMember ? 'Save Profile Changes' : 'Save Member'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Tier Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[230px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search club members by name, designation, unit, or specialty..."
            aria-label="Search club members"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-[#EAECEF] p-1 rounded-lg">
            {(['All', ...TIER_OPTIONS] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  tierFilter === tier
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as 'tier' | 'activity' | 'recent')}
            aria-label="Sort club members"
            className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2"
          >
            <option value="tier">Sort: Club Hierarchy</option>
            <option value="activity">Sort: Highest Activity</option>
            <option value="recent">Sort: Most Recent</option>
          </select>
        </div>
      </div>

      {/* Main Split: Members Directory + Activity & Designation Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-3">
          {visibleMembers.length === 0 ? (
            <div className="bg-white border border-[#E2E6EA] rounded-xl p-10 text-center text-sm text-slate-500">
              No club members match your current filter.
            </div>
          ) : (
            visibleMembers.map((member) => {
              const isSelected = selectedMember?.id === member.id;
              const isCurrentUser = Boolean(user?.uid && member.uid === user.uid);
              const canEdit = isOwner || isCurrentUser || !member.isLiveAccount;
              const canRemove =
                member.clubTier !== 'Owner' &&
                member.id !== 'agent-elena' &&
                (isOwner || !member.isLiveAccount);

              return (
                <article
                  key={member.id}
                  className={`bg-white border rounded-xl p-5 transition-colors space-y-3.5 ${
                    isSelected
                      ? 'border-[#0F4C5C] ring-1 ring-[#0F4C5C]/25'
                      : 'border-[#E2E6EA] hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(member.id);
                        setActivityScope('selected');
                      }}
                      className="flex items-start gap-3.5 text-left min-w-0 flex-1 focus:outline-none"
                    >
                      <div className="relative shrink-0">
                        {member.avatarUrl ? (
                          <img
                            src={member.avatarUrl}
                            alt={member.displayName}
                            className="h-11 w-11 rounded-full object-cover border border-[#E2E6EA]"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-full bg-[#0B1220] text-white flex items-center justify-center font-display text-xs font-bold">
                            {member.initials}
                          </div>
                        )}
                        <span
                          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white ${STATUS_DOT[member.statusBadge]}`}
                          title={member.statusBadge}
                        />
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-semibold text-slate-900 truncate">
                            {member.displayName}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${TIER_STYLES[member.clubTier]}`}
                          >
                            {member.clubTier}
                          </span>
                          {member.isLiveAccount && (
                            <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[#0F4C5C] text-[10px] font-mono">
                              Verified
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[#0F4C5C]">{member.designation}</p>
                        <p className="text-[11px] text-slate-500">
                          {member.unit} · Status: <span className="text-slate-700 font-medium">{member.statusBadge}</span>
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditForm(member)}
                          aria-label={`Edit designation for ${member.displayName}`}
                          className="p-1.5 text-slate-400 hover:text-[#0F4C5C] rounded transition-colors"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                      )}
                      {canRemove && (
                        <button
                          type="button"
                          onClick={() =>
                            onDeleteMember(member.id, member.displayName, Boolean(member.isLiveAccount))
                          }
                          aria-label={`Remove ${member.displayName} from club`}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {member.bio && (
                    <p className="text-xs text-slate-600 leading-relaxed">{member.bio}</p>
                  )}

                  {member.specialties.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {member.specialties.map((spec) => (
                        <span
                          key={spec}
                          className="px-2 py-0.5 rounded bg-[#F8F9FA] border border-[#E2E6EA] text-[11px] text-slate-700"
                        >
                          {spec}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-5 gap-2 pt-3 border-t border-[#E2E6EA] text-center">
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">Cases</p>
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {member.metrics.casesLed}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">Notes</p>
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {member.metrics.notesLogged}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">Pins</p>
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {member.metrics.pinsMapped}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">HUMINT</p>
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {member.metrics.sourcesHandled}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400 uppercase">Score</p>
                      <p className="font-mono text-xs font-bold text-[#0F4C5C] tabular-nums">
                        {member.metrics.totalActivityScore}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Selected User Details & Live Activity Ledger */}
        <aside className="lg:col-span-5 bg-white border border-[#E2E6EA] rounded-xl overflow-hidden lg:sticky lg:top-6">
          <div className="p-5 border-b border-[#E2E6EA] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="h-4 w-4 text-[#0F4C5C] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-slate-900 truncate">
                  {activityScope === 'all'
                    ? 'Club-Wide Activity Stream'
                    : `${selectedMember?.displayName || 'Member'} — Activities`}
                </h2>
              </div>
              <div className="inline-flex items-center gap-1 bg-[#EAECEF] p-0.5 rounded-md text-[11px] shrink-0">
                <button
                  type="button"
                  onClick={() => setActivityScope('selected')}
                  className={`px-2 py-1 rounded font-medium ${
                    activityScope === 'selected'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Member
                </button>
                <button
                  type="button"
                  onClick={() => setActivityScope('all')}
                  className={`px-2 py-1 rounded font-medium ${
                    activityScope === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  All Club
                </button>
              </div>
            </div>

            {selectedMember && activityScope === 'selected' && (
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E6EA] text-xs space-y-1">
                <p className="font-semibold text-slate-900">
                  {selectedMember.designation}
                </p>
                <p className="text-slate-600">
                  {selectedMember.unit} · Joined {formatIstDate(selectedMember.joinedAtIso)} · Last active{' '}
                  {formatIstDateTime(selectedMember.lastActiveIso)}
                </p>
              </div>
            )}
          </div>

          <div className="max-h-[540px] overflow-y-auto desk-scroll divide-y divide-[#E2E6EA]">
            {displayedActivities.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                <Clock className="h-6 w-6 text-slate-300 mx-auto" />
                <p>No recent activity entries recorded yet for this view.</p>
              </div>
            ) : (
              displayedActivities.map((act) => (
                <div key={act.id} className="p-4 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">
                      {act.actorName}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] shrink-0">
                      {act.section}
                    </span>
                  </div>
                  <p className="font-medium text-[#0F4C5C]">
                    {act.actionType}: <span className="text-slate-800">{act.target}</span>
                  </p>
                  {act.detail && (
                    <p className="text-slate-600 leading-relaxed">{act.detail}</p>
                  )}
                  <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {formatIstDateTime(act.timestampIso)}
                  </p>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
