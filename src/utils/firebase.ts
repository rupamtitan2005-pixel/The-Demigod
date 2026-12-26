import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { WorkspaceState } from '../types/intel';
import {
  computeSliceDigests,
  partitionWorkspaceSlices,
  SLICE_KEYS,
  type SliceKey,
} from './cloudSlices';
import {
  CHANGE_REQUEST_LIMITS,
  isOwnerUser,
  sanitizeRequestDraft,
  type ChangeRequestDraft,
  type ChangeRequestRecord,
} from './governance';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isQuotaExceededError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.toLowerCase().includes('quota exceeded');
}

export function getQuotaUpgradeUrl(): string {
  return `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAnalyst(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfileAndPii(user: User): Promise<void> {
  if (!user.emailVerified) {
    throw new Error('Your Google account email must be verified to sync data.');
  }
  const uid = user.uid;
  const displayName = (user.displayName || user.email?.split('@')[0] || 'Meridian Analyst').slice(
    0,
    120
  );
  const photoUrl = (user.photoURL || '').slice(0, 500);
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      const profile: Record<string, unknown> = {
        uid,
        displayName,
        role: 'analyst',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoUrl) profile.photoUrl = photoUrl;
      await setDoc(userRef, profile);
    } else {
      const existing = snap.data();
      if (existing.displayName !== displayName || (photoUrl && existing.photoUrl !== photoUrl)) {
        const patch: Record<string, unknown> = {
          displayName,
          updatedAt: serverTimestamp(),
        };
        if (photoUrl) patch.photoUrl = photoUrl;
        await updateDoc(userRef, patch);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  if (user.email) {
    const piiPath = `users/${uid}/private/info`;
    const piiRef = doc(db, 'users', uid, 'private', 'info');
    try {
      const piiSnap = await getDoc(piiRef);
      if (!piiSnap.exists()) {
        await setDoc(piiRef, {
          ownerId: uid,
          email: user.email.slice(0, 254),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (piiSnap.data().email !== user.email) {
        await updateDoc(piiRef, {
          email: user.email.slice(0, 254),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, piiPath);
    }
  }
}

export async function logCloudAuditEvent(
  uid: string,
  action: string,
  target: string,
  detail: string
): Promise<void> {
  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'auditLogs', logId), {
      ownerId: uid,
      action: action.slice(0, 80),
      target: target.slice(0, 160),
      detail: detail.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function pullSlicesFromCloud(
  uid: string
): Promise<Partial<Record<SliceKey, Record<string, unknown>>>> {
  const path = `users/${uid}/slices`;
  try {
    const q = query(
      collection(db, 'users', uid, 'slices'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const snap = await getDocs(q);
    const out: Partial<Record<SliceKey, Record<string, unknown>>> = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const id = docSnap.id as SliceKey;
      if (SLICE_KEYS.includes(id) && data.payload && typeof data.payload === 'object') {
        out[id] = data.payload as Record<string, unknown>;
      }
    });
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeToUserSlices(
  uid: string,
  onSlices: (slices: Partial<Record<SliceKey, Record<string, unknown>>>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/slices`;
  const q = query(
    collection(db, 'users', uid, 'slices'),
    where('ownerId', '==', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const out: Partial<Record<SliceKey, Record<string, unknown>>> = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const id = docSnap.id as SliceKey;
        if (SLICE_KEYS.includes(id) && data.payload && typeof data.payload === 'object') {
          out[id] = data.payload as Record<string, unknown>;
        }
      });
      onSlices(out);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function pushChangedSlicesToCloud(
  uid: string,
  state: WorkspaceState,
  prevDigests: Partial<Record<SliceKey, string>>,
  knownExisting: Set<SliceKey>,
  forceAll = false
): Promise<{
  digests: Record<SliceKey, string>;
  writtenCount: number;
}> {
  const partitioned = partitionWorkspaceSlices(state);
  const nextDigests = computeSliceDigests(partitioned);
  let writtenCount = 0;

  for (const key of SLICE_KEYS) {
    if (!forceAll && prevDigests[key] === nextDigests[key]) {
      continue;
    }
    const payload = partitioned[key];
    // Skip oversized single slice (> 900KB safety ceiling under Firestore 1MB limit)
    if (nextDigests[key].length > 900_000) {
      console.warn(`Skipping cloud sync for slice "${key}": exceeds 900KB ceiling.`);
      continue;
    }
    const path = `users/${uid}/slices/${key}`;
    const ref = doc(db, 'users', uid, 'slices', key);
    try {
      let exists = knownExisting.has(key);
      if (!exists) {
        const check = await getDoc(ref);
        exists = check.exists();
        if (exists) knownExisting.add(key);
      }
      if (exists) {
        await updateDoc(ref, {
          payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: uid,
          sliceKey: key,
          payload,
          schemaVersion: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownExisting.add(key);
      }
      writtenCount += 1;
    } catch (error) {
      handleFirestoreError(error, existsOrWriteOp(knownExisting.has(key)), path);
    }
  }

  return { digests: nextDigests, writtenCount };
}

function existsOrWriteOp(exists: boolean): OperationType {
  return exists ? OperationType.UPDATE : OperationType.CREATE;
}

export interface AgentChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderPhotoUrl?: string;
  channel: string;
  text: string;
  createdAtIso: string;
}

export function sanitizeChatChannel(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').slice(0, 64);
  return cleaned || 'general';
}

export function subscribeToAgentChat(
  channel: string,
  onMessages: (messages: AgentChatMessage[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const safeChannel = sanitizeChatChannel(channel);
  const q = query(
    collection(db, 'agentChat'),
    orderBy('createdAt', 'desc'),
    limit(150)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const msgs: AgentChatMessage[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const msgChannel = typeof d.channel === 'string' ? d.channel : 'general';
        if (msgChannel !== safeChannel) return;
        const ts = d.createdAt as Timestamp | null | undefined;
        msgs.push({
          id: docSnap.id,
          senderId: typeof d.senderId === 'string' ? d.senderId : '',
          senderName: typeof d.senderName === 'string' ? d.senderName : 'Agent',
          senderPhotoUrl: typeof d.senderPhotoUrl === 'string' ? d.senderPhotoUrl : undefined,
          channel: msgChannel,
          text: typeof d.text === 'string' ? d.text : '',
          createdAtIso: ts?.toDate ? ts.toDate().toISOString() : new Date().toISOString(),
        });
      });
      msgs.sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));
      onMessages(msgs);
    },
    (error) => {
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
}

export async function sendAgentChatMessage(
  user: User,
  channel: string,
  text: string
): Promise<void> {
  const cleanText = text.trim().slice(0, 2000);
  if (!cleanText) return;
  const safeChannel = sanitizeChatChannel(channel);
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `agentChat/${msgId}`;
  const docData: Record<string, unknown> = {
    senderId: user.uid,
    senderName: (user.displayName || user.email?.split('@')[0] || 'Meridian Agent').slice(0, 120),
    channel: safeChannel,
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  if (user.photoURL) {
    docData.senderPhotoUrl = user.photoURL.slice(0, 500);
  }
  try {
    await setDoc(doc(db, 'agentChat', msgId), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAgentChatMessage(msgId: string): Promise<void> {
  const path = `agentChat/${msgId}`;
  try {
    await deleteDoc(doc(db, 'agentChat', msgId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitChangeRequest(
  user: User,
  draft: ChangeRequestDraft
): Promise<string> {
  if (!user.emailVerified || !user.email) {
    throw new Error('Please sign in with a verified Google account to request owner approval.');
  }
  const clean = sanitizeRequestDraft(draft);
  const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `changeRequests/${reqId}`;
  const docData = {
    requesterId: user.uid,
    requesterName: (user.displayName || user.email.split('@')[0] || 'Collaborator').slice(
      0,
      CHANGE_REQUEST_LIMITS.maxRequesterName
    ),
    requesterEmail: user.email.slice(0, CHANGE_REQUEST_LIMITS.maxEmail),
    actionType: clean.actionType,
    entityType: clean.entityType,
    targetLabel: clean.targetLabel,
    summary: clean.summary,
    operation: clean.operation,
    payloadJson: clean.payloadJson,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'changeRequests', reqId), docData);
    return reqId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToChangeRequests(
  user: User,
  onRequests: (requests: ChangeRequestRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const owner = isOwnerUser(user);
  const path = 'changeRequests';
  // Avoid composite index requirement by ordering or filtering cleanly and sorting client-side
  const q = owner
    ? query(collection(db, 'changeRequests'), orderBy('createdAt', 'desc'), limit(120))
    : query(collection(db, 'changeRequests'), where('requesterId', '==', user.uid), limit(80));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChangeRequestRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const createdTs = d.createdAt as Timestamp | null | undefined;
        const updatedTs = d.updatedAt as Timestamp | null | undefined;
        const reviewedTs = d.reviewedAt as Timestamp | null | undefined;
        items.push({
          id: docSnap.id,
          requesterId: typeof d.requesterId === 'string' ? d.requesterId : '',
          requesterName: typeof d.requesterName === 'string' ? d.requesterName : 'Collaborator',
          requesterEmail: typeof d.requesterEmail === 'string' ? d.requesterEmail : '',
          actionType:
            d.actionType === 'add' || d.actionType === 'edit' || d.actionType === 'delete'
              ? d.actionType
              : 'edit',
          entityType: typeof d.entityType === 'string' ? d.entityType : 'Item',
          targetLabel: typeof d.targetLabel === 'string' ? d.targetLabel : '',
          summary: typeof d.summary === 'string' ? d.summary : '',
          operation: typeof d.operation === 'string' ? d.operation : '',
          payloadJson: typeof d.payloadJson === 'string' ? d.payloadJson : '{}',
          status:
            d.status === 'approved' || d.status === 'rejected' || d.status === 'pending'
              ? d.status
              : 'pending',
          reviewNote: typeof d.reviewNote === 'string' ? d.reviewNote : undefined,
          reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
          reviewedAtIso: reviewedTs?.toDate ? reviewedTs.toDate().toISOString() : undefined,
          createdAtIso: createdTs?.toDate ? createdTs.toDate().toISOString() : new Date().toISOString(),
          updatedAtIso: updatedTs?.toDate ? updatedTs.toDate().toISOString() : new Date().toISOString(),
        });
      });
      items.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
      onRequests(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function decideChangeRequest(
  user: User,
  requestId: string,
  status: 'approved' | 'rejected',
  reviewNote?: string
): Promise<void> {
  if (!isOwnerUser(user) || !user.email) {
    throw new Error('Only The Demigod (rupamtitan2005@gmail.com) can approve or reject requests.');
  }
  const path = `changeRequests/${requestId}`;
  const patch: Record<string, unknown> = {
    status,
    reviewedBy: user.email,
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const trimmedNote = reviewNote?.trim().slice(0, CHANGE_REQUEST_LIMITS.maxReviewNote);
  if (trimmedNote) {
    patch.reviewNote = trimmedNote;
  }
  try {
    await updateDoc(doc(db, 'changeRequests', requestId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChangeRequest(requestId: string): Promise<void> {
  const path = `changeRequests/${requestId}`;
  try {
    await deleteDoc(doc(db, 'changeRequests', requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
