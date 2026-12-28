import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { AppleBrandIcon, GoogleBrandIcon } from './AuthBrandIcons';
import type { User } from 'firebase/auth';
import {
  buildOwnerMailtoUrl,
  isOwnerUser,
  OWNER_DISPLAY_NAME,
  OWNER_EMAIL,
  type ChangeRequestRecord,
} from '../utils/governance';
import { formatIstDateTime } from '../utils/time';

interface ApprovalCenterViewProps {
  user: User | null;
  requests: ChangeRequestRecord[];
  onSignIn: () => void;
  onAppleSignIn?: () => void;
  onApprove: (req: ChangeRequestRecord, note: string) => Promise<void>;
  onReject: (req: ChangeRequestRecord, note: string) => Promise<void>;
  onDeleteRequest: (req: ChangeRequestRecord) => Promise<void>;
}

const ACTION_BADGE: Record<ChangeRequestRecord['actionType'], { label: string; cls: string }> = {
  add: { label: 'ADD', cls: 'bg-teal-50 text-[#0F4C5C] border-teal-200' },
  edit: { label: 'EDIT', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  delete: { label: 'DELETE', cls: 'bg-red-50 text-red-700 border-red-200' },
};

const STATUS_BADGE: Record<ChangeRequestRecord['status'], { label: string; cls: string }> = {
  pending: { label: 'Pending Owner Approval', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  approved: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  rejected: { label: 'Rejected', cls: 'bg-red-50 text-red-700 border-red-200' },
};

export function ApprovalCenterView({
  user,
  requests,
  onSignIn,
  onAppleSignIn,
  onApprove,
  onReject,
  onDeleteRequest,
}: ApprovalCenterViewProps) {
  const owner = isOwnerUser(user);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const rejectedCount = requests.filter((r) => r.status === 'rejected').length;

  const filtered =
    filter === 'all' ? requests : requests.filter((r) => r.status === filter);

  const handleAction = async (
    req: ChangeRequestRecord,
    kind: 'approve' | 'reject' | 'delete'
  ) => {
    setBusyId(req.id);
    try {
      const note = notesById[req.id] || '';
      if (kind === 'approve') {
        await onApprove(req, note);
      } else if (kind === 'reject') {
        await onReject(req, note);
      } else {
        await onDeleteRequest(req);
      }
      setNotesById((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="rounded-xl bg-[#0B1220] border border-[#1E293B] desk-graticule p-6 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="font-mono text-[11px] tracking-wide text-teal-300/90 flex items-center gap-1.5">
            {owner ? (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            )}
            Governance · Change Control &amp; Verification
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Owner Verification &amp; Approvals
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
            Protected by <span className="font-semibold text-white">{OWNER_DISPLAY_NAME}</span>{' '}
            (<span className="font-mono text-teal-300">{OWNER_EMAIL}</span>). All additions,
            edits, and deletions from other users are held here for owner verification before being
            applied.
          </p>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {!user ? (
            <>
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold transition-colors border border-slate-200"
              >
                <GoogleBrandIcon className="h-4 w-4 shrink-0" />
                Google Sign In
              </button>
              {onAppleSignIn && (
                <button
                  type="button"
                  onClick={onAppleSignIn}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-black hover:bg-slate-900 text-white text-xs font-semibold transition-colors border border-white/15"
                >
                  <AppleBrandIcon className="h-4 w-4 shrink-0" />
                  Apple ID Sign In
                </button>
              )}
            </>
          ) : owner ? (
            <div className="px-3.5 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              Verified Owner Access Active
            </div>
          ) : (
            <div className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 text-xs font-medium">
              Collaborator Mode · Requests Require Owner Approval
            </div>
          )}
        </div>
      </div>

      {!user ? (
        <section className="bg-white border border-[#DFE4EA] rounded-xl p-8 text-center space-y-3">
          <Clock className="h-8 w-8 text-slate-400 mx-auto" />
          <h2 className="font-display text-base font-semibold text-slate-900">
            Sign in to view or review approval requests
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Sign in as <span className="font-mono text-slate-900">{OWNER_EMAIL}</span> to review and
            approve pending changes, or with Google / Apple ID to track your submitted requests.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold border border-[#DFE4EA]"
            >
              <GoogleBrandIcon className="h-4 w-4 shrink-0" />
              Google Sign In
            </button>
            {onAppleSignIn && (
              <button
                type="button"
                onClick={onAppleSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-black hover:bg-slate-900 text-white text-xs font-semibold"
              >
                <AppleBrandIcon className="h-4 w-4 shrink-0" />
                Apple ID Sign In
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-white border border-[#DFE4EA] rounded-xl p-4">
              <p className="text-xs text-slate-500">Pending Review</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
                {pendingCount}
              </p>
            </div>
            <div className="bg-white border border-[#DFE4EA] rounded-xl p-4">
              <p className="text-xs text-slate-500">Approved</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
                {approvedCount}
              </p>
            </div>
            <div className="bg-white border border-[#DFE4EA] rounded-xl p-4">
              <p className="text-xs text-slate-500">Rejected</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
                {rejectedCount}
              </p>
            </div>
          </div>

          <section className="bg-white border border-[#DFE4EA] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#DFE4EA] flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {owner ? 'Incoming Permission Requests' : 'My Submitted Requests'}
              </h2>
              <div className="flex items-center gap-1 bg-[#F8FAFC] border border-[#DFE4EA] rounded-lg p-1 text-xs">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`px-2.5 py-1 rounded-md capitalize font-medium transition-colors ${
                      filter === tab
                        ? 'bg-[#0F4C5C] text-white'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                {filter === 'pending'
                  ? owner
                    ? 'All caught up — no pending permission requests right now.'
                    : 'You have no pending requests awaiting approval.'
                  : 'No requests match this filter.'}
              </div>
            ) : (
              <div className="divide-y divide-[#DFE4EA]">
                {filtered.map((req) => {
                  const actionStyle = ACTION_BADGE[req.actionType];
                  const statusStyle = STATUS_BADGE[req.status];
                  const isBusy = busyId === req.id;
                  const canDelete = owner || req.status === 'pending';

                  return (
                    <article key={req.id} className="p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${actionStyle.cls}`}
                            >
                              {actionStyle.label}
                            </span>
                            <span className="text-xs font-semibold text-slate-900">
                              {req.entityType}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs text-slate-700 truncate max-w-md">
                              {req.targetLabel}
                            </span>
                          </div>

                          <p className="text-sm text-slate-800 leading-relaxed">{req.summary}</p>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span>
                              Requested by{' '}
                              <span className="font-semibold text-slate-700">
                                {req.requesterName}
                              </span>{' '}
                              (<span className="font-mono">{req.requesterEmail}</span>)
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatIstDateTime(req.createdAtIso)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${statusStyle.cls}`}
                          >
                            {statusStyle.label}
                          </span>
                          {canDelete && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(req, 'delete')}
                              aria-label={owner ? 'Delete request' : 'Withdraw request'}
                              title={owner ? 'Delete request' : 'Withdraw pending request'}
                              className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {req.reviewNote && (
                        <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#DFE4EA] text-xs text-slate-700">
                          <span className="font-semibold text-slate-900">
                            Owner Note ({req.reviewedBy || OWNER_EMAIL}):
                          </span>{' '}
                          {req.reviewNote}
                        </div>
                      )}

                      {req.status === 'pending' && owner && (
                        <div className="pt-2 border-t border-[#DFE4EA] flex flex-col sm:flex-row sm:items-center gap-2.5">
                          <input
                            type="text"
                            value={notesById[req.id] || ''}
                            onChange={(e) =>
                              setNotesById((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Optional note for the requester..."
                            aria-label="Owner review note"
                            className="flex-1 text-xs border border-[#DFE4EA] rounded-md px-3 py-2 bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(req, 'approve')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve &amp; Apply
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleAction(req, 'reject')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-50 transition-colors"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}

                      {req.status === 'pending' && !owner && (
                        <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
                          <a
                            href={buildOwnerMailtoUrl({
                              requesterName: req.requesterName,
                              requesterEmail: req.requesterEmail,
                              actionType: req.actionType,
                              entityType: req.entityType,
                              targetLabel: req.targetLabel,
                              summary: req.summary,
                            })}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F4C5C]/30 text-[#0F4C5C] hover:bg-[#0F4C5C]/5 font-medium"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            Notify {OWNER_EMAIL} by Email
                          </a>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
