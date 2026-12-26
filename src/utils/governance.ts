export const OWNER_EMAIL = 'rupamtitan2005@gmail.com';
export const OWNER_DISPLAY_NAME = 'The Demigod';

export type ApprovalActionType = 'add' | 'edit' | 'delete';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AuthUserLike {
  uid?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  displayName?: string | null;
}

export interface ChangeRequestRecord {
  id: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  actionType: ApprovalActionType;
  entityType: string;
  targetLabel: string;
  summary: string;
  operation: string;
  payloadJson: string;
  status: ApprovalStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ChangeRequestDraft {
  actionType: ApprovalActionType;
  entityType: string;
  targetLabel: string;
  summary: string;
  operation: string;
  payload: Record<string, unknown>;
}

export const CHANGE_REQUEST_LIMITS = {
  maxRequesterName: 120,
  maxEmail: 254,
  maxEntityType: 60,
  maxTargetLabel: 160,
  maxSummary: 400,
  maxOperation: 64,
  maxPayloadJson: 32000,
  maxReviewNote: 400,
} as const;

export function isOwnerUser(user: AuthUserLike | null | undefined): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === OWNER_EMAIL;
}

export function getAccessIdentityLabel(user: AuthUserLike | null | undefined): string {
  if (!user) return 'Guest (Read-Only)';
  if (isOwnerUser(user)) return `${OWNER_DISPLAY_NAME} (Owner)`;
  return user.displayName?.trim() || user.email?.trim() || 'Collaborator';
}

export function sanitizeRequestDraft(draft: ChangeRequestDraft): {
  actionType: ApprovalActionType;
  entityType: string;
  targetLabel: string;
  summary: string;
  operation: string;
  payloadJson: string;
} {
  const safeAction: ApprovalActionType =
    draft.actionType === 'add' || draft.actionType === 'edit' || draft.actionType === 'delete'
      ? draft.actionType
      : 'edit';
  const entityType = draft.entityType.trim().slice(0, CHANGE_REQUEST_LIMITS.maxEntityType) || 'Item';
  const targetLabel =
    draft.targetLabel.trim().slice(0, CHANGE_REQUEST_LIMITS.maxTargetLabel) || entityType;
  const summary =
    draft.summary.trim().slice(0, CHANGE_REQUEST_LIMITS.maxSummary) ||
    `${safeAction.toUpperCase()} ${entityType}: ${targetLabel}`;
  const operation =
    draft.operation.trim().replace(/[^a-zA-Z0-9_]/g, '').slice(0, CHANGE_REQUEST_LIMITS.maxOperation) ||
    'unknown';

  const serialized = JSON.stringify(draft.payload ?? {});
  if (serialized.length > CHANGE_REQUEST_LIMITS.maxPayloadJson) {
    throw new Error('This change request is too large to submit for approval. Please split it into smaller edits.');
  }

  return {
    actionType: safeAction,
    entityType,
    targetLabel,
    summary,
    operation,
    payloadJson: serialized,
  };
}

export function parseRequestPayload(payloadJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(payloadJson) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

export function buildOwnerMailtoUrl(draft: {
  requesterName: string;
  requesterEmail: string;
  actionType: ApprovalActionType;
  entityType: string;
  targetLabel: string;
  summary: string;
}): string {
  const subject = `[Meridian Desk Approval] ${draft.actionType.toUpperCase()} ${draft.entityType}: ${draft.targetLabel}`;
  const body = [
    `Hello ${OWNER_DISPLAY_NAME},`,
    '',
    `A permission request has been submitted on Meridian Desk for your review:`,
    `- Requested by: ${draft.requesterName} (${draft.requesterEmail})`,
    `- Action: ${draft.actionType.toUpperCase()}`,
    `- Section / Type: ${draft.entityType}`,
    `- Target: ${draft.targetLabel}`,
    `- Summary: ${draft.summary}`,
    '',
    `Please open the Approvals section in Meridian Desk to approve or reject this change.`,
  ].join('\n');

  return `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
