import { useEffect, useRef } from 'react';
import { Mic, MicOff, MonitorUp, Phone, Pin, PinOff, VideoOff } from 'lucide-react';
import type { RemotePeerSessionState } from '../utils/webrtc';

interface RemotePeerTileProps {
  session: RemotePeerSessionState;
  speakerMuted: boolean;
  pinned: boolean;
  onTogglePin: (peerId: string) => void;
  onAutoplayBlocked: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function RemotePeerTile({
  session,
  speakerMuted,
  pinned,
  onTogglePin,
  onAutoplayBlocked,
}: RemotePeerTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const { peer, stream, connectionState, rttMs, hasAudio, hasVideo } = session;

  const showVideo = Boolean(
    stream && hasVideo && (peer.camEnabled || peer.screenSharing)
  );

  useEffect(() => {
    const vEl = videoRef.current;
    if (vEl) {
      if (stream && showVideo) {
        if (vEl.srcObject !== stream) {
          vEl.srcObject = stream;
        }
        vEl.muted = true; // Audio is handled cleanly via audioRef to avoid echo
        void vEl.play().catch(() => {});
      } else {
        vEl.srcObject = null;
      }
    }
  }, [stream, showVideo]);

  useEffect(() => {
    const aEl = audioRef.current;
    if (!aEl) return;
    if (stream && hasAudio) {
      if (aEl.srcObject !== stream) {
        aEl.srcObject = stream;
      }
      aEl.muted = speakerMuted;
      void aEl.play().catch((err) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'NotAllowedError') {
          onAutoplayBlocked();
        }
      });
    } else {
      aEl.srcObject = null;
    }
  }, [stream, hasAudio, speakerMuted, onAutoplayBlocked]);

  const statusLabel =
    connectionState === 'connected'
      ? rttMs !== null
        ? `Live · ${rttMs}ms`
        : 'Live'
      : connectionState === 'connecting' || connectionState === 'new'
        ? 'Connecting...'
        : connectionState === 'disconnected'
          ? 'Reconnecting...'
          : connectionState === 'failed'
            ? 'Retry...'
            : peer.inCall
              ? 'Syncing...'
              : 'Lobby';

  return (
    <div
      data-testid={`remote-peer-${peer.peerId}`}
      className={`relative w-full rounded-lg overflow-hidden border bg-[#0B1220] flex items-center justify-center ${
        pinned
          ? 'border-[#6FD0DF] min-h-[220px] sm:min-h-[260px] sm:aspect-video'
          : 'border-white/15 min-h-[190px] sm:min-h-0 sm:aspect-video'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full ${peer.screenSharing ? 'object-contain bg-black' : 'object-cover'} ${
          showVideo ? 'block' : 'hidden'
        }`}
      />
      <audio ref={audioRef} autoPlay playsInline muted={speakerMuted} className="hidden" />

      {!showVideo && (
        <div className="text-center px-4 py-6 space-y-2">
          <div className="h-14 w-14 mx-auto rounded-full bg-[#0F4C5C]/50 border border-[#6FD0DF]/40 flex items-center justify-center text-white font-display font-semibold text-base">
            {getInitials(peer.displayName)}
          </div>
          <p className="text-sm font-semibold text-white truncate max-w-[200px] mx-auto">
            {peer.displayName}
          </p>
          <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1.5">
            {peer.callType === 'voice' ? (
              <>
                <Phone className="h-3 w-3 text-[#6FD0DF]" />
                Voice briefing
              </>
            ) : peer.callType === 'listen' ? (
              'Listen / View mode'
            ) : (
              <>
                <VideoOff className="h-3 w-3 text-slate-400" />
                Camera off
              </>
            )}
          </p>
        </div>
      )}

      {/* Top overlay: Name + live status */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-1.5 min-w-0 bg-slate-950/75 border border-white/10 rounded px-2 py-0.5 text-[11px] text-white backdrop-blur-xs">
          <span
            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
              connectionState === 'connected'
                ? 'bg-emerald-400'
                : peer.inCall
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-slate-400'
            }`}
          />
          <span className="font-medium truncate max-w-[130px]">{peer.displayName}</span>
          {peer.screenSharing && (
            <span className="inline-flex items-center gap-0.5 text-[10px] text-[#6FD0DF] font-mono shrink-0">
              <MonitorUp className="h-2.5 w-2.5" />
              Screen
            </span>
          )}
          <span className="font-mono text-[10px] text-slate-300 shrink-0">· {statusLabel}</span>
        </div>

        <div className="flex items-center gap-1 pointer-events-auto shrink-0">
          <span
            title={peer.micEnabled ? 'Microphone active' : 'Microphone muted'}
            className={`p-1 rounded border border-white/10 ${
              peer.micEnabled
                ? 'bg-slate-950/75 text-emerald-400'
                : 'bg-red-950/85 text-red-300'
            }`}
          >
            {peer.micEnabled ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
          </span>
          <button
            type="button"
            onClick={() => onTogglePin(peer.peerId)}
            aria-label={pinned ? `Unpin ${peer.displayName}` : `Pin ${peer.displayName}`}
            title={pinned ? 'Unpin participant' : 'Pin participant'}
            className="p-1 rounded bg-slate-950/75 hover:bg-slate-900 text-white/90 border border-white/10"
          >
            {pinned ? <PinOff className="h-3 w-3 text-[#6FD0DF]" /> : <Pin className="h-3 w-3" />}
          </button>
        </div>
      </div>
    </div>
  );
}
