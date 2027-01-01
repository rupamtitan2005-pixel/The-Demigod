import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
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
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ClubActivityEntry,
  ClubMemberRecord,
  ClubMemberStatus,
  ClubTier,
  WorkspaceState,
} from '../types/intel';
import {
  computeSliceDigests,
  partitionWorkspaceSlices,
  SLICE_KEYS,
  type SliceKey,
} from './cloudSlices';
import {
  CHANGE_REQUEST_LIMITS,
  isOwnerUser,
  OWNER_DISPLAY_NAME,
  sanitizeRequestDraft,
  type ChangeRequestDraft,
  type ChangeRequestRecord,
} from './governance';
import { makeInitials, sanitizeClubMemberDraft } from './club';
import type { CloudSignalingBridge, RtcPeerPresence, RtcSignalPayload } from './webrtc';

const app = initializeApp(firebaseConfig);
const isBrowser = typeof window !== 'undefined';
let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    isBrowser
      ? {
          experimentalForceLongPolling: true,
          experimentalLongPollingOptions: {
            timeoutSeconds: 20,
          },
          ignoreUndefinedProperties: true,
        }
      : {
          ignoreUndefinedProperties: true,
        },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = firestoreInstance;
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
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code = (error as { code?: string } | null)?.code || '';
    const msg = error instanceof Error ? error.message : String(error);
    if (code === 'permission-denied' || code === 'not-found' || code === 'unavailable') {
      // Expected when signed out (rules deny read) or during transient proxy reconnects
      return;
    }
    if (msg.includes('the client is offline')) {
      console.warn('Firestore startup check: client is currently offline; retrying automatically when online.');
    }
  }
}
if (typeof window !== 'undefined') {
  const scheduleTest = () => {
    window.setTimeout(() => {
      void testConnection();
    }, 2500);
  };
  if (document.readyState === 'complete') {
    scheduleTest();
  } else {
    window.addEventListener('load', scheduleTest, { once: true });
  }
}

void getRedirectResult(auth).catch(() => {
  // Ignore redirect cancellation or stale OAuth callback state
});

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Sign-in popup was blocked by your browser. Please allow popups for this site and try again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Sign-in was cancelled before completion.');
    }
    if (code === 'auth/unauthorized-domain' && typeof window !== 'undefined') {
      throw new Error(
        `Host "${window.location.hostname}" is not in Firebase authorized domains. Add it in Firebase Console > Authentication > Settings.`
      );
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      try {
        await signInWithRedirect(auth, provider);
        throw new Error('Redirecting to Google Sign-In...');
      } catch (redirectErr) {
        throw redirectErr;
      }
    }
    throw err;
  }
}

export async function signInWithApple(): Promise<User> {
  const provider = new OAuthProvider('apple.com');
  provider.addScope('email');
  provider.addScope('name');
  if (typeof navigator !== 'undefined' && navigator.language) {
    provider.setCustomParameters({ locale: navigator.language });
  }

  try {
    const cred = await signInWithPopup(auth, provider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string } | null)?.code || '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Apple Sign-In popup was blocked by your browser. Allow popups for this site and try again.'
      );
    }
    if (code === 'auth/unauthorized-domain' && typeof window !== 'undefined') {
      throw new Error(
        `Host "${window.location.hostname}" is not in Firebase authorized domains. Add it in Firebase Console > Authentication > Settings > Authorized domains.`
      );
    }
    if (
      code === 'auth/operation-not-allowed' ||
      code === 'auth/configuration-not-found' ||
      code === 'auth/invalid-credential'
    ) {
      throw new Error(
        'Apple Sign-In is not configured on this Firebase project yet. Enable Apple in Firebase Console > Authentication > Sign-in method > Apple with your Apple Developer Services ID, Team ID, and Key.'
      );
    }
    if (code === 'auth/account-exists-with-different-credential') {
      throw new Error(
        'An account with this email already exists via Google Sign-In. Please sign in with Google instead.'
      );
    }
    if (code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      throw new Error('Redirecting to Apple Sign-In...');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Apple Sign-In was cancelled before completion.');
    }
    throw err;
  }
}

export async function signOutAnalyst(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfileAndPii(user: User): Promise<void> {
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
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'file';
  isEncrypted?: boolean;
  ciphertextB64?: string;
  ivB64?: string;
  saltB64?: string;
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
          attachmentUrl: typeof d.attachmentUrl === 'string' ? d.attachmentUrl : undefined,
          attachmentName: typeof d.attachmentName === 'string' ? d.attachmentName : undefined,
          attachmentType: d.attachmentType === 'image' || d.attachmentType === 'file' ? d.attachmentType : undefined,
          isEncrypted: Boolean(d.isEncrypted),
          ciphertextB64: typeof d.ciphertextB64 === 'string' ? d.ciphertextB64 : undefined,
          ivB64: typeof d.ivB64 === 'string' ? d.ivB64 : undefined,
          saltB64: typeof d.saltB64 === 'string' ? d.saltB64 : undefined,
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
  text: string,
  options?: {
    attachmentUrl?: string;
    attachmentName?: string;
    attachmentType?: 'image' | 'file';
    isEncrypted?: boolean;
    ciphertextB64?: string;
    ivB64?: string;
    saltB64?: string;
  }
): Promise<void> {
  const cleanText = (text.trim() || 'Attachment').slice(0, 2000);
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
  if (options?.attachmentUrl) {
    if (options.attachmentUrl.length > 800000) {
      throw new Error('Attachment exceeds Firestore cloud sync limit (800 KB encoded). Please use a smaller image or document.');
    }
    docData.attachmentUrl = options.attachmentUrl;
    docData.attachmentName = (options.attachmentName || 'Attachment').slice(0, 160);
    docData.attachmentType = options.attachmentType || 'file';
  }
  if (options?.isEncrypted && options.ciphertextB64 && options.ivB64 && options.saltB64) {
    docData.isEncrypted = true;
    docData.ciphertextB64 = options.ciphertextB64.slice(0, 16000);
    docData.ivB64 = options.ivB64.slice(0, 64);
    docData.saltB64 = options.saltB64.slice(0, 64);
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

export const RETENTION_DAYS = 5;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface CloudCallRecord {
  id: string;
  callId: string;
  roomLabel: string;
  callerId: string;
  callerName: string;
  callType: 'video' | 'voice';
  status: 'initiated' | 'active' | 'completed';
  durationSeconds?: number;
  participantCount?: number;
  createdAtIso: string;
}

export async function logCloudCallRecord(
  user: User,
  entry: {
    callId: string;
    roomLabel: string;
    callType: 'video' | 'voice';
    status: 'initiated' | 'active' | 'completed';
    durationSeconds?: number;
    participantCount?: number;
  }
): Promise<void> {
  const cleanId = entry.callId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  try {
    await setDoc(doc(db, 'callRecords', cleanId), {
      callId: cleanId,
      roomLabel: entry.roomLabel.slice(0, 120),
      callerId: user.uid,
      callerName: (user.displayName || user.email?.split('@')[0] || 'Analyst').slice(0, 120),
      callType: entry.callType,
      status: entry.status,
      durationSeconds: entry.durationSeconds ?? 0,
      participantCount: entry.participantCount ?? 1,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Call record log notice:', error);
  }
}

export async function updateCloudCallRecord(
  callId: string,
  patch: {
    status: 'initiated' | 'active' | 'completed';
    durationSeconds: number;
    participantCount: number;
  }
): Promise<void> {
  const cleanId = callId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  try {
    await updateDoc(doc(db, 'callRecords', cleanId), {
      status: patch.status,
      durationSeconds: Math.max(0, Math.round(patch.durationSeconds)),
      participantCount: Math.max(1, Math.round(patch.participantCount)),
    });
  } catch (error) {
    console.warn('Call record update notice:', error);
  }
}

export function createFirestoreCallBridge(user: User): CloudSignalingBridge {
  const sanitizeFirestoreId = (raw: string, maxLen: number) =>
    (raw || 'default').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen) || 'default';

  const twoHoursAgoMs = () => Date.now() - 2 * 60 * 60 * 1000;

  return {
    async upsertPeer(rawRoomId: string, peer: RtcPeerPresence): Promise<void> {
      const roomId = sanitizeFirestoreId(rawRoomId, 128);
      const peerId = sanitizeFirestoreId(peer.peerId, 96);
      await setDoc(doc(db, 'callRooms', roomId, 'peers', peerId), {
        roomId,
        peerId,
        uid: user.uid,
        displayName: (peer.displayName || 'Desk Agent').slice(0, 120),
        inCall: Boolean(peer.inCall),
        callType: peer.callType,
        micEnabled: Boolean(peer.micEnabled),
        camEnabled: Boolean(peer.camEnabled),
        screenSharing: Boolean(peer.screenSharing),
        joinedAtMs: Math.max(0, Math.round(peer.joinedAtMs)),
        updatedAt: serverTimestamp(),
      });
    },

    async removePeer(rawRoomId: string, rawPeerId: string): Promise<void> {
      const roomId = sanitizeFirestoreId(rawRoomId, 128);
      const peerId = sanitizeFirestoreId(rawPeerId, 96);
      await deleteDoc(doc(db, 'callRooms', roomId, 'peers', peerId));
    },

    subscribePeers(rawRoomId: string, onPeers: (peers: RtcPeerPresence[]) => void): () => void {
      const roomId = sanitizeFirestoreId(rawRoomId, 128);
      const q = query(
        collection(db, 'callRooms', roomId, 'peers'),
        where('roomId', '==', roomId),
        limit(24)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          const out: RtcPeerPresence[] = [];
          const cutoff = twoHoursAgoMs();
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            const ts = d.updatedAt as Timestamp | null | undefined;
            const updatedAtMs = ts?.toMillis ? ts.toMillis() : Date.now();
            if (updatedAtMs < cutoff) return;
            out.push({
              peerId: typeof d.peerId === 'string' ? d.peerId : docSnap.id,
              displayName: typeof d.displayName === 'string' ? d.displayName : 'Desk Agent',
              uid: typeof d.uid === 'string' ? d.uid : undefined,
              inCall: Boolean(d.inCall),
              callType:
                d.callType === 'voice' || d.callType === 'listen' ? d.callType : 'video',
              micEnabled: d.micEnabled !== false,
              camEnabled: d.camEnabled !== false,
              screenSharing: Boolean(d.screenSharing),
              joinedAtMs: typeof d.joinedAtMs === 'number' ? d.joinedAtMs : updatedAtMs,
              updatedAtMs,
            });
          });
          onPeers(out);
        },
        (err) => {
          console.warn('Call room peers sync notice:', err);
        }
      );
    },

    async sendSignal(rawRoomId: string, signal: RtcSignalPayload): Promise<void> {
      const roomId = sanitizeFirestoreId(rawRoomId, 128);
      const signalId = sanitizeFirestoreId(signal.signalId, 96);
      const fromPeerId = sanitizeFirestoreId(signal.fromPeerId, 96);
      const docPayload: Record<string, unknown> = {
        signalId,
        roomId,
        fromPeerId,
        fromUid: user.uid,
        type: signal.type,
        createdAt: serverTimestamp(),
      };
      if (signal.toPeerId) {
        docPayload.toPeerId = sanitizeFirestoreId(signal.toPeerId, 96);
      }
      if (signal.sdp) {
        docPayload.sdpType = String(signal.sdp.type || '').slice(0, 32);
        docPayload.sdp = String(signal.sdp.sdp || '').slice(0, 48000);
      }
      if (Array.isArray(signal.candidates) && signal.candidates.length > 0) {
        docPayload.candidates = signal.candidates.slice(0, 48).map((c) => ({
          candidate: String(c.candidate || '').slice(0, 2000),
          sdpMid: c.sdpMid ?? '',
          sdpMLineIndex: typeof c.sdpMLineIndex === 'number' ? c.sdpMLineIndex : 0,
        }));
      }
      await setDoc(doc(db, 'callRooms', roomId, 'signals', signalId), docPayload);
    },

    subscribeSignals(
      rawRoomId: string,
      localPeerId: string,
      onSignal: (signal: RtcSignalPayload) => void
    ): () => void {
      const roomId = sanitizeFirestoreId(rawRoomId, 128);
      const cleanLocalId = sanitizeFirestoreId(localPeerId, 96);
      const joinCutoffMs = Date.now() - 15_000;
      const q = query(
        collection(db, 'callRooms', roomId, 'signals'),
        where('roomId', '==', roomId),
        orderBy('createdAt', 'desc'),
        limit(40)
      );
      return onSnapshot(
        q,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            const d = change.doc.data();
            const ts = d.createdAt as Timestamp | null | undefined;
            const createdAtMs = ts?.toMillis ? ts.toMillis() : Date.now();
            if (createdAtMs < joinCutoffMs) return;
            const fromPeerId = typeof d.fromPeerId === 'string' ? d.fromPeerId : '';
            const toPeerId = typeof d.toPeerId === 'string' ? d.toPeerId : undefined;
            if (!fromPeerId || fromPeerId === cleanLocalId) return;
            if (toPeerId && toPeerId !== cleanLocalId) return;
            onSignal({
              signalId: typeof d.signalId === 'string' ? d.signalId : change.doc.id,
              roomId,
              fromPeerId,
              toPeerId,
              type:
                d.type === 'offer' ||
                d.type === 'answer' ||
                d.type === 'ice' ||
                d.type === 'bye' ||
                d.type === 'ping'
                  ? d.type
                  : 'ping',
              sdp:
                typeof d.sdp === 'string' && typeof d.sdpType === 'string'
                  ? { type: d.sdpType, sdp: d.sdp }
                  : undefined,
              candidates: Array.isArray(d.candidates)
                ? (d.candidates as RTCIceCandidateInit[])
                : undefined,
              createdAtMs,
            });
          });
        },
        (err) => {
          console.warn('Call room signals sync notice:', err);
        }
      );
    },
  };
}

export function subscribeToCallRecords(
  onRecords: (records: CloudCallRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'callRecords'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const records: CloudCallRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const ts = d.createdAt as Timestamp | null | undefined;
        records.push({
          id: docSnap.id,
          callId: typeof d.callId === 'string' ? d.callId : docSnap.id,
          roomLabel: typeof d.roomLabel === 'string' ? d.roomLabel : 'Secure Comms',
          callerId: typeof d.callerId === 'string' ? d.callerId : '',
          callerName: typeof d.callerName === 'string' ? d.callerName : 'Analyst',
          callType: d.callType === 'voice' ? 'voice' : 'video',
          status: d.status === 'completed' || d.status === 'active' ? d.status : 'initiated',
          durationSeconds: typeof d.durationSeconds === 'number' ? d.durationSeconds : 0,
          participantCount: typeof d.participantCount === 'number' ? d.participantCount : 1,
          createdAtIso: ts?.toDate ? ts.toDate().toISOString() : new Date().toISOString(),
        });
      });
      onRecords(records);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function cleanupStaleChatsAndCallRecords(user: User): Promise<{
  deletedChats: number;
  deletedCalls: number;
}> {
  if (!user.uid) return { deletedChats: 0, deletedCalls: 0 };
  const cutoffDate = new Date(Date.now() - RETENTION_MS);
  let deletedChats = 0;
  let deletedCalls = 0;

  try {
    const chatSnap = await getDocs(
      query(collection(db, 'agentChat'), where('createdAt', '<=', cutoffDate), limit(100))
    );
    for (const d of chatSnap.docs) {
      try {
        await deleteDoc(d.ref);
        deletedChats++;
      } catch {
        // Continue
      }
    }

    const callSnap = await getDocs(
      query(collection(db, 'callRecords'), where('createdAt', '<=', cutoffDate), limit(100))
    );
    for (const d of callSnap.docs) {
      try {
        await deleteDoc(d.ref);
        deletedCalls++;
      } catch {
        // Continue
      }
    }
  } catch (err) {
    console.warn('Auto-purge 5-day retention notice:', err);
  }

  return { deletedChats, deletedCalls };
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

export async function ensureClubMemberProfile(user: User): Promise<void> {
  if (!user.emailVerified) return;
  const uid = user.uid;
  const owner = isOwnerUser(user);
  const memberPath = `clubMembers/${uid}`;
  const ref = doc(db, 'clubMembers', uid);
  const displayName = (
    owner
      ? OWNER_DISPLAY_NAME
      : user.displayName || user.email?.split('@')[0] || 'Meridian Collaborator'
  ).slice(0, 120);
  const photoUrl = (user.photoURL || '').slice(0, 500);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const record: Record<string, unknown> = {
        uid,
        displayName,
        designation: owner
          ? 'Founder, Owner & Principal Strategic Director'
          : 'Verified Desk Collaborator',
        unit: owner ? 'Strategic Command' : 'Collaborative Desk',
        clubTier: owner ? 'Owner' : 'Collaborator',
        statusBadge: 'Active',
        bio: owner
          ? 'Workspace owner overseeing approvals, country dossiers, intelligence publications, and analyst operations.'
          : 'Verified analyst contributing field notes, research records, and geopolitical tracking.',
        specialties: owner
          ? ['Governance', 'Strategic Warning', 'Executive Oversight']
          : ['Collaborative Research', 'OSINT Analysis'],
        lastAction: 'Joined Meridian Club',
        actionsCount: 1,
        joinedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoUrl) record.photoUrl = photoUrl;
      await setDoc(ref, record);
    } else {
      const patch: Record<string, unknown> = {
        displayName,
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoUrl) patch.photoUrl = photoUrl;
      await updateDoc(ref, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export function subscribeToClubMembers(
  onMembers: (members: ClubMemberRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'clubMembers';
  const q = query(collection(db, path), limit(60));
  return onSnapshot(
    q,
    (snapshot) => {
      const out: ClubMemberRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const joinedTs = d.joinedAt as Timestamp | null | undefined;
        const activeTs = d.lastActiveAt as Timestamp | null | undefined;
        const name = typeof d.displayName === 'string' ? d.displayName : 'Meridian Member';
        const tier: ClubTier =
          d.clubTier === 'Owner' ||
          d.clubTier === 'Senior Fellow' ||
          d.clubTier === 'Analyst' ||
          d.clubTier === 'Collaborator'
            ? d.clubTier
            : 'Collaborator';
        const status: ClubMemberStatus =
          d.statusBadge === 'Active' ||
          d.statusBadge === 'On Mission' ||
          d.statusBadge === 'Offline'
            ? d.statusBadge
            : 'Active';
        out.push({
          id: docSnap.id,
          uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
          displayName: name,
          designation: typeof d.designation === 'string' ? d.designation : 'Research Analyst',
          unit: typeof d.unit === 'string' ? d.unit : 'Strategic Desk',
          clubTier: tier,
          statusBadge: status,
          bio: typeof d.bio === 'string' ? d.bio : '',
          specialties: Array.isArray(d.specialties)
            ? d.specialties.filter((s): s is string => typeof s === 'string').slice(0, 8)
            : [],
          avatarUrl: typeof d.photoUrl === 'string' ? d.photoUrl : undefined,
          initials: makeInitials(name),
          lastAction: typeof d.lastAction === 'string' ? d.lastAction : undefined,
          actionsCount: typeof d.actionsCount === 'number' ? d.actionsCount : 0,
          joinedAtIso: joinedTs?.toDate ? joinedTs.toDate().toISOString() : new Date().toISOString(),
          lastActiveIso: activeTs?.toDate ? activeTs.toDate().toISOString() : new Date().toISOString(),
          isLiveAccount: true,
        });
      });
      onMembers(out);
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

export function subscribeToClubActivities(
  onActivities: (activities: ClubActivityEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'clubActivities';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snapshot) => {
      const out: ClubActivityEntry[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        const ts = d.createdAt as Timestamp | null | undefined;
        out.push({
          id: docSnap.id,
          actorId: typeof d.actorUid === 'string' ? d.actorUid : '',
          actorName: typeof d.actorName === 'string' ? d.actorName : 'Meridian Analyst',
          actorDesignation:
            typeof d.actorDesignation === 'string' ? d.actorDesignation : 'Desk Analyst',
          actionType: typeof d.actionType === 'string' ? d.actionType : 'Activity',
          target: typeof d.target === 'string' ? d.target : '',
          detail: typeof d.detail === 'string' ? d.detail : '',
          section: typeof d.section === 'string' ? d.section : 'Workspace',
          timestampIso: ts?.toDate ? ts.toDate().toISOString() : new Date().toISOString(),
          source: 'cloud',
        });
      });
      onActivities(out);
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

export async function updateCloudClubMember(
  user: User,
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
): Promise<void> {
  const clean = sanitizeClubMemberDraft(patch);
  const path = `clubMembers/${memberId}`;
  const owner = isOwnerUser(user);
  const updatePayload: Record<string, unknown> = owner
    ? {
        displayName: clean.displayName,
        designation: clean.designation,
        unit: clean.unit,
        clubTier: clean.clubTier,
        statusBadge: clean.statusBadge,
        bio: clean.bio,
        specialties: clean.specialties.length > 0 ? clean.specialties : ['General Research'],
        updatedAt: serverTimestamp(),
      }
    : {
        unit: clean.unit,
        statusBadge: clean.statusBadge,
        bio: clean.bio,
        specialties: clean.specialties.length > 0 ? clean.specialties : ['General Research'],
        updatedAt: serverTimestamp(),
      };

  try {
    await updateDoc(doc(db, 'clubMembers', memberId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudClubMember(memberId: string): Promise<void> {
  const path = `clubMembers/${memberId}`;
  try {
    await deleteDoc(doc(db, 'clubMembers', memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function logClubActivity(
  user: User,
  entry: {
    actionType: string;
    target: string;
    detail: string;
    section: string;
  }
): Promise<void> {
  if (!user.emailVerified) return;
  const actId = `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `clubActivities/${actId}`;
  const owner = isOwnerUser(user);
  try {
    await setDoc(doc(db, 'clubActivities', actId), {
      actorUid: user.uid,
      actorName: (
        owner ? OWNER_DISPLAY_NAME : user.displayName || user.email?.split('@')[0] || 'Collaborator'
      ).slice(0, 120),
      actorDesignation: owner ? 'Founder & Owner' : 'Verified Collaborator',
      actionType: (entry.actionType.trim() || 'Workspace update').slice(0, 80),
      target: (entry.target.trim() || 'Workspace').slice(0, 160),
      detail: (entry.detail.trim() || 'Activity recorded').slice(0, 400),
      section: (entry.section.trim() || 'Workspace').slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
