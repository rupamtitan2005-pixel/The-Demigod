export interface RtcPeerPresence {
  peerId: string;
  displayName: string;
  uid?: string;
  inCall: boolean;
  callType: 'video' | 'voice' | 'listen';
  micEnabled: boolean;
  camEnabled: boolean;
  screenSharing: boolean;
  joinedAtMs: number;
  updatedAtMs: number;
}

export interface RtcSignalRecord {
  signalId: string;
  roomId: string;
  fromPeerId: string;
  toPeerId?: string;
  type: 'offer' | 'answer' | 'ice' | 'bye' | 'ping';
  sdp?: { type: string; sdp: string };
  candidates?: Array<{
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    usernameFragment?: string | null;
  }>;
  createdAtMs: number;
}

interface StoredPeer extends RtcPeerPresence {
  lastSeenMs: number;
}

interface SseSubscriber {
  peerId: string;
  send: (eventName: string, payload: unknown) => void;
}

const PEER_TTL_MS = 95_000;
const SIGNAL_TTL_MS = 65_000;
const MAX_ROOM_SIGNALS = 150;

const rooms = new Map<string, Map<string, StoredPeer>>();
const sseSubscribers = new Map<string, Map<string, SseSubscriber>>();
const roomSignals = new Map<string, RtcSignalRecord[]>();

export function normalizeRtcRoomId(raw: string): string {
  const trimmed = (raw || '').trim();
  const sixDigits = trimmed.match(/^(?:room\s*)?(\d{3})[-\s]?(\d{3})$/i);
  if (sixDigits) {
    return `${sixDigits[1]}-${sixDigits[2]}`;
  }
  const clean = trimmed
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return clean || 'MeridianDesk-Command-Briefing';
}

function sanitizePeerInput(raw: Partial<RtcPeerPresence> & { peerId: string }): StoredPeer {
  const now = Date.now();
  const cleanPeerId = raw.peerId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  const callType =
    raw.callType === 'voice' || raw.callType === 'listen' ? raw.callType : 'video';
  return {
    peerId: cleanPeerId,
    displayName: (raw.displayName || 'Desk Agent').trim().slice(0, 80) || 'Desk Agent',
    uid: typeof raw.uid === 'string' && raw.uid.trim() ? raw.uid.trim().slice(0, 128) : undefined,
    inCall: Boolean(raw.inCall),
    callType,
    micEnabled: raw.micEnabled !== false,
    camEnabled: raw.camEnabled !== false,
    screenSharing: Boolean(raw.screenSharing),
    joinedAtMs: typeof raw.joinedAtMs === 'number' && raw.joinedAtMs > 0 ? raw.joinedAtMs : now,
    updatedAtMs: now,
    lastSeenMs: now,
  };
}

function toPublicPeer(peer: StoredPeer): RtcPeerPresence {
  return {
    peerId: peer.peerId,
    displayName: peer.displayName,
    uid: peer.uid,
    inCall: peer.inCall,
    callType: peer.callType,
    micEnabled: peer.micEnabled,
    camEnabled: peer.camEnabled,
    screenSharing: peer.screenSharing,
    joinedAtMs: peer.joinedAtMs,
    updatedAtMs: peer.updatedAtMs,
  };
}

function pruneRoom(roomId: string, now = Date.now()): void {
  const room = rooms.get(roomId);
  if (room) {
    const expired: string[] = [];
    for (const [peerId, peer] of room.entries()) {
      // Keep peer alive if an SSE stream is actively open for this peer
      const hasSse = sseSubscribers.get(roomId)?.has(peerId) ?? false;
      if (!hasSse && now - peer.lastSeenMs > PEER_TTL_MS) {
        expired.push(peerId);
      }
    }
    for (const peerId of expired) {
      room.delete(peerId);
      broadcastRoomEvent(roomId, 'peer-left', { roomId, peerId }, peerId);
    }
    if (room.size === 0 && !(sseSubscribers.get(roomId)?.size)) {
      rooms.delete(roomId);
    }
  }

  const sigs = roomSignals.get(roomId);
  if (sigs) {
    const filtered = sigs.filter((s) => now - s.createdAtMs <= SIGNAL_TTL_MS);
    if (filtered.length === 0) {
      roomSignals.delete(roomId);
    } else if (filtered.length !== sigs.length) {
      roomSignals.set(roomId, filtered);
    }
  }
}

function broadcastRoomEvent(
  roomId: string,
  eventName: string,
  payload: unknown,
  excludePeerId?: string
): void {
  const subs = sseSubscribers.get(roomId);
  if (!subs) return;
  for (const [subPeerId, sub] of subs.entries()) {
    if (excludePeerId && subPeerId === excludePeerId) continue;
    try {
      sub.send(eventName, payload);
    } catch {
      // Ignore broken streams; close listener cleans up
    }
  }
}

export function listRoomPeers(rawRoomId: string): RtcPeerPresence[] {
  const roomId = normalizeRtcRoomId(rawRoomId);
  pruneRoom(roomId);
  const room = rooms.get(roomId);
  if (!room) return [];
  return Array.from(room.values())
    .sort((a, b) => a.joinedAtMs - b.joinedAtMs)
    .map(toPublicPeer);
}

export function upsertRoomPeer(
  rawRoomId: string,
  input: Partial<RtcPeerPresence> & { peerId: string }
): { roomId: string; peer: RtcPeerPresence; peers: RtcPeerPresence[]; isNew: boolean } {
  const roomId = normalizeRtcRoomId(rawRoomId);
  pruneRoom(roomId);
  let room = rooms.get(roomId);
  if (!room) {
    room = new Map<string, StoredPeer>();
    rooms.set(roomId, room);
  }
  const cleanId = input.peerId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  const existing = room.get(cleanId);
  const next = sanitizePeerInput({
    ...existing,
    ...input,
    peerId: cleanId,
    joinedAtMs: existing?.joinedAtMs ?? input.joinedAtMs,
  });
  room.set(cleanId, next);

  const pub = toPublicPeer(next);
  const isNew = !existing;
  broadcastRoomEvent(roomId, isNew ? 'peer-joined' : 'peer-updated', { roomId, peer: pub }, cleanId);
  return {
    roomId,
    peer: pub,
    peers: listRoomPeers(roomId),
    isNew,
  };
}

export function removeRoomPeer(rawRoomId: string, rawPeerId: string): { roomId: string; removed: boolean } {
  const roomId = normalizeRtcRoomId(rawRoomId);
  const peerId = (rawPeerId || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  const room = rooms.get(roomId);
  const subs = sseSubscribers.get(roomId);
  subs?.delete(peerId);
  if (subs && subs.size === 0) {
    sseSubscribers.delete(roomId);
  }
  const removed = Boolean(room?.delete(peerId));
  if (room && room.size === 0 && !(sseSubscribers.get(roomId)?.size)) {
    rooms.delete(roomId);
  }
  if (removed) {
    broadcastRoomEvent(roomId, 'peer-left', { roomId, peerId }, peerId);
  }
  return { roomId, removed };
}

export function relayRoomSignal(
  rawRoomId: string,
  input: Omit<RtcSignalRecord, 'roomId' | 'createdAtMs'>
): { ok: true; record: RtcSignalRecord } | { ok: false; error: string } {
  const roomId = normalizeRtcRoomId(rawRoomId);
  const fromPeerId = (input.fromPeerId || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  if (!fromPeerId) {
    return { ok: false, error: 'Missing fromPeerId.' };
  }
  const allowedTypes = ['offer', 'answer', 'ice', 'bye', 'ping'] as const;
  if (!allowedTypes.includes(input.type)) {
    return { ok: false, error: 'Unsupported WebRTC signal type.' };
  }

  const now = Date.now();
  pruneRoom(roomId, now);

  // Refresh sender presence liveness on signal
  const room = rooms.get(roomId);
  const sender = room?.get(fromPeerId);
  if (sender) {
    sender.lastSeenMs = now;
  }

  const toPeerId = input.toPeerId
    ? input.toPeerId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96)
    : undefined;

  const record: RtcSignalRecord = {
    signalId:
      (input.signalId || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96) ||
      `sig-${now}-${Math.random().toString(36).slice(2, 8)}`,
    roomId,
    fromPeerId,
    toPeerId,
    type: input.type,
    sdp:
      input.sdp && typeof input.sdp.sdp === 'string' && typeof input.sdp.type === 'string'
        ? { type: input.sdp.type.slice(0, 32), sdp: input.sdp.sdp.slice(0, 48000) }
        : undefined,
    candidates: Array.isArray(input.candidates)
      ? input.candidates.slice(0, 48).map((c) => ({
          candidate: String(c.candidate || '').slice(0, 2000),
          sdpMid: typeof c.sdpMid === 'string' ? c.sdpMid.slice(0, 64) : c.sdpMid ?? null,
          sdpMLineIndex:
            typeof c.sdpMLineIndex === 'number' && Number.isFinite(c.sdpMLineIndex)
              ? c.sdpMLineIndex
              : null,
          usernameFragment:
            typeof c.usernameFragment === 'string' ? c.usernameFragment.slice(0, 128) : null,
        }))
      : undefined,
    createdAtMs: now,
  };

  const queue = roomSignals.get(roomId) ?? [];
  queue.push(record);
  if (queue.length > MAX_ROOM_SIGNALS) {
    queue.splice(0, queue.length - MAX_ROOM_SIGNALS);
  }
  roomSignals.set(roomId, queue);

  const subs = sseSubscribers.get(roomId);
  if (subs) {
    if (toPeerId) {
      const targetSub = subs.get(toPeerId);
      if (targetSub) {
        try {
          targetSub.send('signal', record);
        } catch {
          // Ignore closed stream
        }
      }
    } else {
      broadcastRoomEvent(roomId, 'signal', record, fromPeerId);
    }
  }

  return { ok: true, record };
}

export function getRoomSnapshot(
  rawRoomId: string,
  forPeerId?: string,
  sinceMs = 0
): {
  roomId: string;
  peers: RtcPeerPresence[];
  signals: RtcSignalRecord[];
  serverNow: number;
} {
  const roomId = normalizeRtcRoomId(rawRoomId);
  const now = Date.now();
  pruneRoom(roomId, now);

  const cleanPeerId = (forPeerId || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  const sender = cleanPeerId ? rooms.get(roomId)?.get(cleanPeerId) : undefined;
  if (sender) {
    sender.lastSeenMs = now;
  }

  const allSignals = roomSignals.get(roomId) ?? [];
  const signals = allSignals.filter(
    (s) =>
      s.createdAtMs > sinceMs &&
      (!cleanPeerId || !s.toPeerId || s.toPeerId === cleanPeerId) &&
      (!cleanPeerId || s.fromPeerId !== cleanPeerId)
  );

  return {
    roomId,
    peers: listRoomPeers(roomId),
    signals,
    serverNow: now,
  };
}

export function attachRoomSseSubscriber(
  rawRoomId: string,
  peerInput: Partial<RtcPeerPresence> & { peerId: string },
  send: (eventName: string, payload: unknown) => void
): () => void {
  const { roomId, peers } = upsertRoomPeer(rawRoomId, peerInput);
  const cleanPeerId = peerInput.peerId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 96);
  let subs = sseSubscribers.get(roomId);
  if (!subs) {
    subs = new Map<string, SseSubscriber>();
    sseSubscribers.set(roomId, subs);
  }
  const subObj: SseSubscriber = { peerId: cleanPeerId, send };
  subs.set(cleanPeerId, subObj);

  try {
    send('roster', { roomId, peers });
  } catch {
    // Ignore immediate close
  }

  return () => {
    const currentSubs = sseSubscribers.get(roomId);
    // Only detach/remove if this is still the registered subscriber (handles fast reconnects safely)
    if (currentSubs?.get(cleanPeerId) === subObj) {
      removeRoomPeer(roomId, cleanPeerId);
    }
  };
}

export function resetRtcSignalingForTest(): void {
  rooms.clear();
  sseSubscribers.clear();
  roomSignals.clear();
}
