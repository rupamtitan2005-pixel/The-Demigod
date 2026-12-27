import { normalizeCallRoomId } from './ai';

export type RtcCallMode = 'video' | 'voice' | 'listen';

export interface RtcPeerPresence {
  peerId: string;
  displayName: string;
  uid?: string;
  inCall: boolean;
  callType: RtcCallMode;
  micEnabled: boolean;
  camEnabled: boolean;
  screenSharing: boolean;
  joinedAtMs: number;
  updatedAtMs: number;
}

export interface RtcSignalPayload {
  signalId: string;
  roomId: string;
  fromPeerId: string;
  toPeerId?: string;
  type: 'offer' | 'answer' | 'ice' | 'bye' | 'ping';
  sdp?: { type: string; sdp: string };
  candidates?: RTCIceCandidateInit[];
  createdAtMs: number;
}

export interface RemotePeerSessionState {
  peer: RtcPeerPresence;
  stream: MediaStream | null;
  connectionState: RTCPeerConnectionState | 'idle';
  iceConnectionState: RTCIceConnectionState | 'new';
  rttMs: number | null;
  hasAudio: boolean;
  hasVideo: boolean;
}

export interface CloudSignalingBridge {
  upsertPeer: (roomId: string, peer: RtcPeerPresence) => Promise<void>;
  removePeer: (roomId: string, peerId: string) => Promise<void>;
  subscribePeers: (
    roomId: string,
    onPeers: (peers: RtcPeerPresence[]) => void
  ) => () => void;
  sendSignal: (roomId: string, signal: RtcSignalPayload) => Promise<void>;
  subscribeSignals: (
    roomId: string,
    localPeerId: string,
    onSignal: (signal: RtcSignalPayload) => void
  ) => () => void;
}

export const DEFAULT_RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

/**
 * Deterministic glare-prevention rule:
 * Strictly one side of any (localPeerId, remotePeerId) pair is the designated initiator.
 */
export function shouldInitiateOffer(localPeerId: string, remotePeerId: string): boolean {
  if (!localPeerId || !remotePeerId || localPeerId === remotePeerId) return false;
  return localPeerId < remotePeerId;
}

export function isPolitePeer(localPeerId: string, remotePeerId: string): boolean {
  return !shouldInitiateOffer(localPeerId, remotePeerId);
}

/**
 * Normalizes manual room input: preserves 6-digit numeric codes (482910 -> 482-910)
 * and named room identifiers cleanly.
 */
export function formatJoinRoomInput(raw: string): string {
  const trimmed = (raw || '').trim();
  const sixDigits = trimmed.match(/^(?:room\s*)?(\d{3})[-\s]?(\d{3})$/i);
  if (sixDigits) {
    return `${sixDigits[1]}-${sixDigits[2]}`;
  }
  return normalizeCallRoomId(trimmed);
}

export function createStablePeerId(uid?: string): string {
  const prefix = uid ? uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) : 'agent';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return `${prefix}-${rand}`;
}

export function buildSignalId(fromPeerId: string, type: string): string {
  return `${fromPeerId.slice(0, 12)}-${type}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

interface PeerConnectionEntry {
  pc: RTCPeerConnection;
  remoteStream: MediaStream;
  dataChannel: RTCDataChannel | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  outboundIceBuffer: RTCIceCandidateInit[];
  iceFlushTimer: number | null;
  iceRestartAttempted: boolean;
  connectionState: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState;
  rttMs: number | null;
}

export interface WebRTCRoomClientOptions {
  roomId: string;
  localPeerId: string;
  displayName: string;
  uid?: string;
  cloudBridge?: CloudSignalingBridge | null;
  onRosterChange: (peers: RtcPeerPresence[]) => void;
  onRemoteStatesChange: (states: RemotePeerSessionState[]) => void;
  onTransportStatus?: (status: { sseConnected: boolean; cloudConnected: boolean }) => void;
  onError?: (message: string) => void;
}

export class WebRTCRoomClient {
  private roomId: string;
  private readonly localPeerId: string;
  private displayName: string;
  private uid?: string;
  private cloudBridge: CloudSignalingBridge | null;
  private readonly onRosterChange: (peers: RtcPeerPresence[]) => void;
  private readonly onRemoteStatesChange: (states: RemotePeerSessionState[]) => void;
  private readonly onTransportStatus?: (status: {
    sseConnected: boolean;
    cloudConnected: boolean;
  }) => void;
  private readonly onError?: (message: string) => void;

  private localState: RtcPeerPresence;
  private localStream: MediaStream | null = null;
  private sseSource: EventSource | null = null;
  private ssePeers = new Map<string, RtcPeerPresence>();
  private cloudPeers = new Map<string, RtcPeerPresence>();
  private cloudPeerUnsub: (() => void) | null = null;
  private cloudSigUnsub: (() => void) | null = null;
  private peers = new Map<string, PeerConnectionEntry>();
  private seenSignalIds = new Set<string>();
  private pollTimer: number | null = null;
  private statsTimer: number | null = null;
  private lastSignalSinceMs = 0;
  private destroyed = false;
  private sseConnected = false;
  private cloudConnected = false;

  constructor(options: WebRTCRoomClientOptions) {
    this.roomId = normalizeCallRoomId(options.roomId);
    this.localPeerId = options.localPeerId;
    this.displayName = options.displayName || 'Desk Agent';
    this.uid = options.uid;
    this.cloudBridge = options.cloudBridge ?? null;
    this.onRosterChange = options.onRosterChange;
    this.onRemoteStatesChange = options.onRemoteStatesChange;
    this.onTransportStatus = options.onTransportStatus;
    this.onError = options.onError;

    const now = Date.now();
    this.localState = {
      peerId: this.localPeerId,
      displayName: this.displayName,
      uid: this.uid,
      inCall: false,
      callType: 'video',
      micEnabled: true,
      camEnabled: true,
      screenSharing: false,
      joinedAtMs: now,
      updatedAtMs: now,
    };
  }

  public start(): void {
    if (this.destroyed) return;
    this.connectSse();
    this.connectCloud();
    void this.syncHttpRoomSnapshot(true);

    // Lightweight fallback poll only when SSE isn't currently connected or to catch missed frames
    this.pollTimer = window.setInterval(() => {
      if (this.destroyed) return;
      void this.syncHttpRoomSnapshot(false);
    }, 6000);

    this.statsTimer = window.setInterval(() => {
      if (this.destroyed || this.peers.size === 0) return;
      void this.collectConnectionStats();
    }, 3000);
  }

  public updateIdentity(displayName: string, uid?: string, cloudBridge?: CloudSignalingBridge | null): void {
    this.displayName = displayName || 'Desk Agent';
    this.uid = uid;
    this.localState = {
      ...this.localState,
      displayName: this.displayName,
      uid: this.uid,
      updatedAtMs: Date.now(),
    };
    if (cloudBridge !== undefined && cloudBridge !== this.cloudBridge) {
      this.disconnectCloud();
      this.cloudBridge = cloudBridge;
      this.connectCloud();
    }
    void this.publishLocalPresence();
  }

  public getRoomId(): string {
    return this.roomId;
  }

  public async setCallSession(options: {
    inCall: boolean;
    callType: RtcCallMode;
    stream: MediaStream | null;
    micEnabled: boolean;
    camEnabled: boolean;
    screenSharing: boolean;
  }): Promise<void> {
    if (this.destroyed) return;
    const wasInCall = this.localState.inCall;
    this.localStream = options.stream;
    this.localState = {
      ...this.localState,
      inCall: options.inCall,
      callType: options.callType,
      micEnabled: options.micEnabled,
      camEnabled: options.camEnabled,
      screenSharing: options.screenSharing,
      updatedAtMs: Date.now(),
    };

    if (!options.inCall) {
      // Tear down active RTCPeerConnections cleanly while staying in room lobby
      if (wasInCall) {
        void this.dispatchSignal({
          signalId: buildSignalId(this.localPeerId, 'bye'),
          roomId: this.roomId,
          fromPeerId: this.localPeerId,
          type: 'bye',
          createdAtMs: Date.now(),
        });
      }
      this.closeAllPeerConnections();
    } else {
      await this.syncStreamIntoAllPeers(options.stream);
    }

    await this.publishLocalPresence();
    this.reconcilePeers();
    this.emitRemoteStates();
  }

  public async updateLocalMedia(options: {
    stream: MediaStream | null;
    callType?: RtcCallMode;
    micEnabled?: boolean;
    camEnabled?: boolean;
    screenSharing?: boolean;
  }): Promise<void> {
    if (this.destroyed) return;
    const streamChanged = options.stream !== this.localStream;
    this.localStream = options.stream;
    this.localState = {
      ...this.localState,
      ...(options.callType !== undefined ? { callType: options.callType } : {}),
      ...(options.micEnabled !== undefined ? { micEnabled: options.micEnabled } : {}),
      ...(options.camEnabled !== undefined ? { camEnabled: options.camEnabled } : {}),
      ...(options.screenSharing !== undefined ? { screenSharing: options.screenSharing } : {}),
      updatedAtMs: Date.now(),
    };
    if (streamChanged && this.localState.inCall) {
      await this.syncStreamIntoAllPeers(options.stream);
    }
    await this.publishLocalPresence();
    this.emitRemoteStates();
  }

  public sendBeaconLeave(): void {
    try {
      const payload = JSON.stringify({
        roomId: this.roomId,
        peerId: this.localPeerId,
      });
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon('/api/rtc/leave', new Blob([payload], { type: 'text/plain' }));
      }
    } catch {
      // Ignore unload errors
    }
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.sseSource) {
      this.sseSource.close();
      this.sseSource = null;
    }
    this.disconnectCloud();
    this.closeAllPeerConnections();

    this.sendBeaconLeave();
    void fetch('/api/rtc/leave', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomId: this.roomId, peerId: this.localPeerId }),
      keepalive: true,
    }).catch(() => {});

    if (this.cloudBridge) {
      void this.cloudBridge.removePeer(this.roomId, this.localPeerId).catch(() => {});
    }
  }

  private connectSse(): void {
    if (typeof EventSource === 'undefined' || this.destroyed) return;
    if (this.sseSource) {
      this.sseSource.close();
      this.sseSource = null;
    }
    const qs = new URLSearchParams({
      roomId: this.roomId,
      peerId: this.localPeerId,
      displayName: this.localState.displayName,
      uid: this.localState.uid || '',
      inCall: this.localState.inCall ? '1' : '0',
      callType: this.localState.callType,
      micEnabled: this.localState.micEnabled ? '1' : '0',
      camEnabled: this.localState.camEnabled ? '1' : '0',
      screenSharing: this.localState.screenSharing ? '1' : '0',
    });
    const es = new EventSource(`/api/rtc/stream?${qs.toString()}`);
    this.sseSource = es;

    es.onopen = () => {
      this.sseConnected = true;
      this.onTransportStatus?.({ sseConnected: true, cloudConnected: this.cloudConnected });
    };

    es.onerror = () => {
      this.sseConnected = false;
      this.onTransportStatus?.({ sseConnected: false, cloudConnected: this.cloudConnected });
    };

    es.addEventListener('roster', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { peers?: RtcPeerPresence[] };
        if (Array.isArray(data.peers)) {
          this.ssePeers.clear();
          for (const p of data.peers) {
            if (p.peerId && p.peerId !== this.localPeerId) {
              this.ssePeers.set(p.peerId, p);
            }
          }
          this.emitMergedRoster();
          this.reconcilePeers();
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });

    es.addEventListener('peer-joined', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { peer?: RtcPeerPresence };
        if (data.peer && data.peer.peerId !== this.localPeerId) {
          this.ssePeers.set(data.peer.peerId, data.peer);
          this.emitMergedRoster();
          this.reconcilePeers();
        }
      } catch {
        // Ignore
      }
    });

    es.addEventListener('peer-updated', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { peer?: RtcPeerPresence };
        if (data.peer && data.peer.peerId !== this.localPeerId) {
          this.ssePeers.set(data.peer.peerId, data.peer);
          this.emitMergedRoster();
          this.reconcilePeers();
        }
      } catch {
        // Ignore
      }
    });

    es.addEventListener('peer-left', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { peerId?: string };
        if (data.peerId) {
          this.ssePeers.delete(data.peerId);
          this.closePeerConnection(data.peerId);
          this.emitMergedRoster();
          this.emitRemoteStates();
        }
      } catch {
        // Ignore
      }
    });

    es.addEventListener('signal', (ev: MessageEvent) => {
      try {
        const signal = JSON.parse(ev.data) as RtcSignalPayload;
        void this.handleIncomingSignal(signal);
      } catch {
        // Ignore
      }
    });
  }

  private connectCloud(): void {
    if (!this.cloudBridge || this.destroyed) return;
    this.disconnectCloud();
    this.cloudConnected = true;
    this.onTransportStatus?.({ sseConnected: this.sseConnected, cloudConnected: true });

    void this.cloudBridge.upsertPeer(this.roomId, this.localState).catch(() => {});

    this.cloudPeerUnsub = this.cloudBridge.subscribePeers(this.roomId, (peers) => {
      this.cloudPeers.clear();
      for (const p of peers) {
        if (p.peerId && p.peerId !== this.localPeerId) {
          this.cloudPeers.set(p.peerId, p);
        }
      }
      this.emitMergedRoster();
      this.reconcilePeers();
    });

    this.cloudSigUnsub = this.cloudBridge.subscribeSignals(
      this.roomId,
      this.localPeerId,
      (signal) => {
        void this.handleIncomingSignal(signal);
      }
    );
  }

  private disconnectCloud(): void {
    this.cloudPeerUnsub?.();
    this.cloudPeerUnsub = null;
    this.cloudSigUnsub?.();
    this.cloudSigUnsub = null;
    this.cloudPeers.clear();
    this.cloudConnected = false;
    this.onTransportStatus?.({ sseConnected: this.sseConnected, cloudConnected: false });
  }

  private async syncHttpRoomSnapshot(joinFirst: boolean): Promise<void> {
    try {
      if (joinFirst) {
        const res = await fetch('/api/rtc/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: this.roomId, ...this.localState }),
        });
        if (res.ok) {
          const data = (await res.json()) as { peers?: RtcPeerPresence[] };
          if (Array.isArray(data.peers)) {
            this.ssePeers.clear();
            for (const p of data.peers) {
              if (p.peerId && p.peerId !== this.localPeerId) {
                this.ssePeers.set(p.peerId, p);
              }
            }
            this.emitMergedRoster();
            this.reconcilePeers();
          }
        }
        return;
      }

      const qs = new URLSearchParams({
        roomId: this.roomId,
        peerId: this.localPeerId,
        since: String(this.lastSignalSinceMs),
      });
      const res = await fetch(`/api/rtc/room?${qs.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        peers?: RtcPeerPresence[];
        signals?: RtcSignalPayload[];
        serverNow?: number;
      };
      if (typeof data.serverNow === 'number') {
        this.lastSignalSinceMs = Math.max(this.lastSignalSinceMs, data.serverNow - 2000);
      }
      if (Array.isArray(data.peers)) {
        const activeIds = new Set<string>();
        for (const p of data.peers) {
          if (p.peerId && p.peerId !== this.localPeerId) {
            activeIds.add(p.peerId);
            this.ssePeers.set(p.peerId, p);
          }
        }
        for (const oldId of Array.from(this.ssePeers.keys())) {
          if (!activeIds.has(oldId)) {
            this.ssePeers.delete(oldId);
            if (!this.cloudPeers.has(oldId)) {
              this.closePeerConnection(oldId);
            }
          }
        }
        this.emitMergedRoster();
        this.reconcilePeers();
      }
      if (Array.isArray(data.signals)) {
        for (const sig of data.signals) {
          await this.handleIncomingSignal(sig);
        }
      }
    } catch {
      // Transient network hiccup; next poll/SSE recovers
    }
  }

  private async publishLocalPresence(): Promise<void> {
    if (this.destroyed) return;
    const tasks: Promise<unknown>[] = [
      fetch('/api/rtc/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: this.roomId, ...this.localState }),
      }).catch(() => {}),
    ];
    if (this.cloudBridge) {
      tasks.push(this.cloudBridge.upsertPeer(this.roomId, this.localState).catch(() => {}));
    }
    await Promise.allSettled(tasks);
  }

  private async dispatchSignal(signal: RtcSignalPayload): Promise<void> {
    if (this.destroyed) return;
    const tasks: Promise<unknown>[] = [
      fetch('/api/rtc/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(signal),
      }).catch(() => {}),
    ];
    if (this.cloudBridge) {
      tasks.push(this.cloudBridge.sendSignal(this.roomId, signal).catch(() => {}));
    }
    await Promise.allSettled(tasks);
  }

  private getMergedPeersMap(): Map<string, RtcPeerPresence> {
    const merged = new Map<string, RtcPeerPresence>();
    for (const [id, peer] of this.cloudPeers.entries()) {
      merged.set(id, peer);
    }
    for (const [id, peer] of this.ssePeers.entries()) {
      const existing = merged.get(id);
      if (!existing || peer.updatedAtMs >= existing.updatedAtMs) {
        merged.set(id, peer);
      }
    }
    return merged;
  }

  private emitMergedRoster(): void {
    const list = Array.from(this.getMergedPeersMap().values()).sort(
      (a, b) => a.joinedAtMs - b.joinedAtMs
    );
    this.onRosterChange(list);
  }

  private emitRemoteStates(): void {
    const merged = this.getMergedPeersMap();
    const out: RemotePeerSessionState[] = [];
    for (const peer of Array.from(merged.values()).sort((a, b) => a.joinedAtMs - b.joinedAtMs)) {
      const entry = this.peers.get(peer.peerId);
      const stream = entry?.remoteStream ?? null;
      const tracks = stream ? stream.getTracks() : [];
      out.push({
        peer,
        stream,
        connectionState: entry?.connectionState ?? 'idle',
        iceConnectionState: entry?.iceConnectionState ?? 'new',
        rttMs: entry?.rttMs ?? null,
        hasAudio: tracks.some((t) => t.kind === 'audio' && t.readyState === 'live'),
        hasVideo: tracks.some((t) => t.kind === 'video' && t.readyState === 'live'),
      });
    }
    this.onRemoteStatesChange(out);
  }

  private reconcilePeers(): void {
    if (this.destroyed) return;
    const merged = this.getMergedPeersMap();

    // Remove peer connections whose remote peer left or exited the call
    for (const peerId of Array.from(this.peers.keys())) {
      const remotePeer = merged.get(peerId);
      if (!this.localState.inCall || !remotePeer || !remotePeer.inCall) {
        this.closePeerConnection(peerId);
      }
    }

    if (!this.localState.inCall) {
      this.emitRemoteStates();
      return;
    }

    for (const [remotePeerId, remotePeer] of merged.entries()) {
      if (!remotePeer.inCall) continue;
      const existing = this.peers.get(remotePeerId);
      if (!existing) {
        const entry = this.createPeerConnection(remotePeerId);
        if (shouldInitiateOffer(this.localPeerId, remotePeerId)) {
          void this.initiateOffer(remotePeerId, entry);
        }
      }
    }

    this.emitRemoteStates();
  }

  private createPeerConnection(remotePeerId: string): PeerConnectionEntry {
    const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIGURATION);
    const remoteStream = new MediaStream();
    const entry: PeerConnectionEntry = {
      pc,
      remoteStream,
      dataChannel: null,
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      outboundIceBuffer: [],
      iceFlushTimer: null,
      iceRestartAttempted: false,
      connectionState: pc.connectionState,
      iceConnectionState: pc.iceConnectionState,
      rttMs: null,
    };

    // Always include a lightweight ordered control DataChannel on the initiator so
    // ICE/DTLS transport connects cleanly even when both peers join in Listen-Only mode.
    if (shouldInitiateOffer(this.localPeerId, remotePeerId)) {
      try {
        const dc = pc.createDataChannel('meridian-sync', { ordered: true });
        entry.dataChannel = dc;
        dc.onopen = () => {
          this.emitRemoteStates();
          void this.collectConnectionStats();
        };
      } catch {
        // Ignore if DataChannel is unavailable in a restricted environment
      }
    }

    pc.ondatachannel = (ev) => {
      entry.dataChannel = ev.channel;
      ev.channel.onopen = () => {
        this.emitRemoteStates();
        void this.collectConnectionStats();
      };
    };

    this.attachLocalMediaToPc(pc);

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0];
      if (stream) {
        for (const t of stream.getTracks()) {
          if (!entry.remoteStream.getTracks().some((existing) => existing.id === t.id)) {
            entry.remoteStream.addTrack(t);
          }
        }
      } else if (ev.track) {
        if (!entry.remoteStream.getTracks().some((existing) => existing.id === ev.track.id)) {
          entry.remoteStream.addTrack(ev.track);
        }
      }
      ev.track.onended = () => {
        entry.remoteStream.removeTrack(ev.track);
        this.emitRemoteStates();
      };
      this.emitRemoteStates();
    };

    pc.onicecandidate = (ev) => {
      if (!ev.candidate) return;
      entry.outboundIceBuffer.push(ev.candidate.toJSON());
      if (entry.iceFlushTimer === null) {
        entry.iceFlushTimer = window.setTimeout(() => {
          entry.iceFlushTimer = null;
          if (entry.outboundIceBuffer.length === 0 || this.destroyed) return;
          const batch = entry.outboundIceBuffer.splice(0, 48);
          void this.dispatchSignal({
            signalId: buildSignalId(this.localPeerId, 'ice'),
            roomId: this.roomId,
            fromPeerId: this.localPeerId,
            toPeerId: remotePeerId,
            type: 'ice',
            candidates: batch,
            createdAtMs: Date.now(),
          });
        }, 220);
      }
    };

    pc.onconnectionstatechange = () => {
      entry.connectionState = pc.connectionState;
      if (pc.connectionState === 'failed' && !entry.iceRestartAttempted) {
        entry.iceRestartAttempted = true;
        if (shouldInitiateOffer(this.localPeerId, remotePeerId)) {
          void this.initiateOffer(remotePeerId, entry, { iceRestart: true });
        }
      } else if (pc.connectionState === 'connected') {
        entry.iceRestartAttempted = false;
      }
      this.emitRemoteStates();
    };

    pc.oniceconnectionstatechange = () => {
      entry.iceConnectionState = pc.iceConnectionState;
      this.emitRemoteStates();
    };

    this.peers.set(remotePeerId, entry);
    return entry;
  }

  private attachLocalMediaToPc(pc: RTCPeerConnection): void {
    const audioTracks = this.localStream?.getAudioTracks() ?? [];
    const videoTracks = this.localStream?.getVideoTracks() ?? [];

    if (audioTracks.length > 0 && this.localStream) {
      pc.addTrack(audioTracks[0], this.localStream);
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    if (videoTracks.length > 0 && this.localStream) {
      pc.addTrack(videoTracks[0], this.localStream);
    } else {
      pc.addTransceiver('video', { direction: 'recvonly' });
    }
  }

  private async syncStreamIntoAllPeers(stream: MediaStream | null): Promise<void> {
    const nextAudio = stream?.getAudioTracks()[0] ?? null;
    const nextVideo = stream?.getVideoTracks()[0] ?? null;

    for (const [remotePeerId, entry] of this.peers.entries()) {
      const { pc } = entry;
      let needsRenegotiation = false;
      const transceivers = pc.getTransceivers();

      const audioTransceiver = transceivers.find(
        (t) => t.receiver.track?.kind === 'audio' || t.sender.track?.kind === 'audio'
      );
      if (audioTransceiver) {
        if (audioTransceiver.sender.track !== nextAudio) {
          await audioTransceiver.sender.replaceTrack(nextAudio).catch(() => {});
        }
        const desiredDir: RTCRtpTransceiverDirection = nextAudio ? 'sendrecv' : 'recvonly';
        if (audioTransceiver.direction !== desiredDir) {
          audioTransceiver.direction = desiredDir;
          needsRenegotiation = true;
        }
      } else if (nextAudio && stream) {
        pc.addTrack(nextAudio, stream);
        needsRenegotiation = true;
      }

      const videoTransceiver = transceivers.find(
        (t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video'
      );
      if (videoTransceiver) {
        if (videoTransceiver.sender.track !== nextVideo) {
          await videoTransceiver.sender.replaceTrack(nextVideo).catch(() => {});
        }
        const desiredDir: RTCRtpTransceiverDirection = nextVideo ? 'sendrecv' : 'recvonly';
        if (videoTransceiver.direction !== desiredDir) {
          videoTransceiver.direction = desiredDir;
          needsRenegotiation = true;
        }
      } else if (nextVideo && stream) {
        pc.addTrack(nextVideo, stream);
        needsRenegotiation = true;
      }

      if (needsRenegotiation) {
        void this.initiateOffer(remotePeerId, entry);
      }
    }
  }

  private async initiateOffer(
    remotePeerId: string,
    entry: PeerConnectionEntry,
    opts?: { iceRestart?: boolean }
  ): Promise<void> {
    if (this.destroyed || entry.makingOffer) return;
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer(opts?.iceRestart ? { iceRestart: true } : undefined);
      if (entry.pc.signalingState !== 'stable' && !opts?.iceRestart) {
        return;
      }
      await entry.pc.setLocalDescription(offer);
      if (!entry.pc.localDescription) return;
      await this.dispatchSignal({
        signalId: buildSignalId(this.localPeerId, 'offer'),
        roomId: this.roomId,
        fromPeerId: this.localPeerId,
        toPeerId: remotePeerId,
        type: 'offer',
        sdp: {
          type: entry.pc.localDescription.type,
          sdp: entry.pc.localDescription.sdp,
        },
        createdAtMs: Date.now(),
      });
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : 'Unable to start WebRTC peer offer.');
    } finally {
      entry.makingOffer = false;
    }
  }

  private async handleIncomingSignal(signal: RtcSignalPayload): Promise<void> {
    if (this.destroyed) return;
    if (!signal || !signal.signalId || signal.fromPeerId === this.localPeerId) return;
    if (signal.toPeerId && signal.toPeerId !== this.localPeerId) return;
    if (this.seenSignalIds.has(signal.signalId)) return;
    this.seenSignalIds.add(signal.signalId);
    if (this.seenSignalIds.size > 500) {
      const oldest = this.seenSignalIds.values().next().value;
      if (oldest) this.seenSignalIds.delete(oldest);
    }

    if (signal.type === 'bye') {
      this.closePeerConnection(signal.fromPeerId);
      this.emitRemoteStates();
      return;
    }

    if (!this.localState.inCall) {
      // Ignore WebRTC offers until user clicks Start Voice / Video / Listen-Only
      return;
    }

    let entry = this.peers.get(signal.fromPeerId);
    if (!entry) {
      entry = this.createPeerConnection(signal.fromPeerId);
    }
    const { pc } = entry;

    try {
      if (signal.type === 'offer' && signal.sdp) {
        const polite = isPolitePeer(this.localPeerId, signal.fromPeerId);
        const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
        entry.ignoreOffer = !polite && offerCollision;
        if (entry.ignoreOffer) {
          return;
        }
        await pc.setRemoteDescription(
          new RTCSessionDescription({
            type: signal.sdp.type as RTCSdpType,
            sdp: signal.sdp.sdp,
          })
        );
        await this.flushPendingIce(entry);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (pc.localDescription) {
          await this.dispatchSignal({
            signalId: buildSignalId(this.localPeerId, 'answer'),
            roomId: this.roomId,
            fromPeerId: this.localPeerId,
            toPeerId: signal.fromPeerId,
            type: 'answer',
            sdp: {
              type: pc.localDescription.type,
              sdp: pc.localDescription.sdp,
            },
            createdAtMs: Date.now(),
          });
        }
      } else if (signal.type === 'answer' && signal.sdp) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(
            new RTCSessionDescription({
              type: signal.sdp.type as RTCSdpType,
              sdp: signal.sdp.sdp,
            })
          );
          await this.flushPendingIce(entry);
        }
      } else if (signal.type === 'ice' && Array.isArray(signal.candidates)) {
        for (const cand of signal.candidates) {
          if (!cand || !cand.candidate) continue;
          if (pc.remoteDescription && pc.remoteDescription.type) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch {
              if (!entry.ignoreOffer) {
                // Ignore stale ICE candidate
              }
            }
          } else {
            entry.pendingIce.push(cand);
          }
        }
      }
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : 'WebRTC signaling error.');
    }

    this.emitRemoteStates();
  }

  private async flushPendingIce(entry: PeerConnectionEntry): Promise<void> {
    if (!entry.pc.remoteDescription || entry.pendingIce.length === 0) return;
    const queued = entry.pendingIce.splice(0, entry.pendingIce.length);
    for (const cand of queued) {
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        // Ignore invalid/stale candidate
      }
    }
  }

  private async collectConnectionStats(): Promise<void> {
    let changed = false;
    for (const entry of this.peers.values()) {
      if (entry.pc.connectionState !== 'connected') continue;
      try {
        const stats = await entry.pc.getStats();
        let nextRtt: number | null = null;
        stats.forEach((report) => {
          if (
            report.type === 'candidate-pair' &&
            report.state === 'succeeded' &&
            typeof report.currentRoundTripTime === 'number'
          ) {
            nextRtt = Math.round(report.currentRoundTripTime * 1000);
          }
        });
        if (nextRtt !== entry.rttMs) {
          entry.rttMs = nextRtt;
          changed = true;
        }
      } catch {
        // Ignore getStats errors
      }
    }
    if (changed) {
      this.emitRemoteStates();
    }
  }

  private closePeerConnection(remotePeerId: string): void {
    const entry = this.peers.get(remotePeerId);
    if (!entry) return;
    if (entry.iceFlushTimer !== null) {
      window.clearTimeout(entry.iceFlushTimer);
      entry.iceFlushTimer = null;
    }
    entry.pc.ontrack = null;
    entry.pc.ondatachannel = null;
    entry.pc.onicecandidate = null;
    entry.pc.onconnectionstatechange = null;
    entry.pc.oniceconnectionstatechange = null;
    try {
      entry.dataChannel?.close();
    } catch {
      // Ignore DataChannel close error
    }
    try {
      entry.pc.close();
    } catch {
      // Ignore close error
    }
    this.peers.delete(remotePeerId);
  }

  private closeAllPeerConnections(): void {
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeerConnection(peerId);
    }
  }
}
