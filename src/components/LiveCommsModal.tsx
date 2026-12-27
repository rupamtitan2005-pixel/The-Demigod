import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeftRight,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FlipHorizontal2,
  Headphones,
  Languages,
  Loader2,
  Lock,
  LogIn,
  Mic,
  MicOff,
  MonitorUp,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildConferenceRoomId,
  buildConferenceRoomUrl,
  normalizeCallRoomId,
  TRANSLATION_LANGUAGES,
  translateTextAi,
} from '../utils/ai';
import { downloadReportPdf } from '../utils/pdf';
import {
  buildAudioConstraints,
  buildFallbackVideoConstraints,
  buildScreenConstraints,
  buildVideoConstraints,
  classifyMediaError,
  computeRmsLevel,
  formatTrackStats,
  VIDEO_QUALITY_PRESETS,
  type MediaPermissionState,
  type VideoQualityPreset,
} from '../utils/media';
import {
  createSpeechPlayer,
  findLocaleByLanguageLabel,
  formatSpeechError,
  getVoicesForLocale,
  isSpeechRecognitionFatal,
  PLAYBACK_RATES,
  resolveSpeechLocale,
  type PlaybackRate,
  type SpeechPlayer,
  type SpeechPlayerState,
} from '../utils/speech';
import {
  createFirestoreCallBridge,
  logCloudCallRecord,
  RETENTION_DAYS,
  subscribeToCallRecords,
  updateCloudCallRecord,
  type CloudCallRecord,
} from '../utils/firebase';
import {
  createStablePeerId,
  formatJoinRoomInput,
  WebRTCRoomClient,
  type RemotePeerSessionState,
  type RtcCallMode,
  type RtcPeerPresence,
} from '../utils/webrtc';
import { downloadTextFile } from '../utils/storage';
import { formatIstDateTime, nowIstClock, nowIstLabel } from '../utils/time';
import { RemotePeerTile } from './RemotePeerTile';
import { VoiceRecorderButton } from './VoiceRecorderButton';

export type CommsHubTab = 'call' | 'video' | 'translate';

export interface CommsHubContext {
  roomLabel: string;
  initialTab?: CommsHubTab;
  initialText?: string;
}

interface LiveCommsModalProps {
  open: boolean;
  context: CommsHubContext;
  user?: User | null;
  embedded?: boolean;
  fixedMode?: 'video' | 'translate';
  onClose: () => void;
  onNotify: (msg: string) => void;
}

interface TranscriptEntry {
  id: string;
  timestamp: string;
  sourceLang: string;
  targetLang: string;
  sourceLocale: string;
  targetLocale: string;
  sourceText: string;
  translatedText: string;
}

type VoiceInputState = 'idle' | 'listening' | 'paused' | 'ducked';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  return (win.SpeechRecognition || win.webkitSpeechRecognition || null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function generateNumericRoomCode(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  const str = String(num);
  return `${str.slice(0, 3)}-${str.slice(3)}`;
}

export function normalizeNumericRoomCode(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 6);
  if (digits.length === 6) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  return digits;
}

export function LiveCommsModal({
  open,
  context,
  user = null,
  embedded = false,
  fixedMode,
  onClose,
  onNotify,
}: LiveCommsModalProps) {
  const [tab, setTab] = useState<CommsHubTab>(
    fixedMode === 'translate' ? 'translate' : context.initialTab ?? 'video'
  );
  const [roomInput, setRoomInput] = useState(() => normalizeCallRoomId(context.roomLabel));
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedRoom, setCopiedRoom] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [callRecords, setCallRecords] = useState<CloudCallRecord[]>([]);
  const activeCallIdRef = useRef<string | null>(null);
  const activeCallTypeRef = useRef<'video' | 'voice'>('video');
  const activeCallStartedAtRef = useRef<number | null>(null);
  const activeCallRoomRef = useRef<string>('');
  const peakParticipantsRef = useRef<number>(1);
  const lastContextRoomRef = useRef<string>(context.roomLabel);

  // Multi-user WebRTC peer room state
  const localPeerIdRef = useRef<string>(createStablePeerId(user?.uid));
  const rtcClientRef = useRef<WebRTCRoomClient | null>(null);
  const [roomRoster, setRoomRoster] = useState<RtcPeerPresence[]>([]);
  const [remoteSessions, setRemoteSessions] = useState<RemotePeerSessionState[]>([]);
  const [callModeActive, setCallModeActive] = useState<RtcCallMode>('video');
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [pinnedPeerId, setPinnedPeerId] = useState<string | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  // Local media studio state (getUserMedia + getDisplayMedia)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const meterBarRef = useRef<HTMLDivElement | null>(null);
  const meterPeakRef = useRef(0);
  const wantListeningRef = useRef(false);

  const [inLocalCall, setInLocalCall] = useState(false);
  const [startingMedia, setStartingMedia] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mirrorCam, setMirrorCam] = useState(true);
  const [callSeconds, setCallSeconds] = useState(0);
  const [mediaError, setMediaError] = useState<{ title: string; hint: string } | null>(null);
  const [qualityPreset, setQualityPreset] = useState<VideoQualityPreset>('720p');
  const [trackStats, setTrackStats] = useState('');
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('default');
  const [selectedCamId, setSelectedCamId] = useState('default');
  const [camPerm, setCamPerm] = useState<MediaPermissionState>('prompt');
  const [micPerm, setMicPerm] = useState<MediaPermissionState>('prompt');
  const inLocalCallRef = useRef(inLocalCall);
  const callModeActiveRef = useRef(callModeActive);
  const micEnabledRef = useRef(micEnabled);
  const camEnabledRef = useRef(camEnabled);
  const screenSharingRef = useRef(screenSharing);
  inLocalCallRef.current = inLocalCall;
  callModeActiveRef.current = callModeActive;
  micEnabledRef.current = micEnabled;
  camEnabledRef.current = camEnabled;
  screenSharingRef.current = screenSharing;

  // Live translation & voice interpreter state
  const [sourceCode, setSourceCode] = useState('auto');
  const [targetCode, setTargetCode] = useState('hi');
  const [draftText, setDraftText] = useState(context.initialText ?? '');
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [latestTranslation, setLatestTranslation] = useState<TranscriptEntry | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [voiceState, setVoiceState] = useState<VoiceInputState>('idle');
  const [interimText, setInterimText] = useState('');
  const [speechRate, setSpeechRate] = useState<PlaybackRate>(1);
  const [selectedVoiceName, setSelectedVoiceName] = useState('');
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speechState, setSpeechState] = useState<SpeechPlayerState>({
    status: 'idle',
    chunkIndex: 0,
    totalChunks: 0,
    activeId: null,
    activeText: '',
    usedFallbackVoice: false,
    error: null,
  });

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const restartBackoffRef = useRef(0);
  const voiceStateRef = useRef<VoiceInputState>('idle');
  const sourceCodeRef = useRef(sourceCode);
  const targetCodeRef = useRef(targetCode);
  const autoSpeakRef = useRef(autoSpeak);
  const autoTranslateRef = useRef(autoTranslate);
  const speechRateRef = useRef<PlaybackRate>(speechRate);
  const selectedVoiceNameRef = useRef(selectedVoiceName);
  const speechPlayerRef = useRef<SpeechPlayer | null>(null);

  sourceCodeRef.current = sourceCode;
  targetCodeRef.current = targetCode;
  autoSpeakRef.current = autoSpeak;
  autoTranslateRef.current = autoTranslate;
  speechRateRef.current = speechRate;
  selectedVoiceNameRef.current = selectedVoiceName;

  const setVoiceMode = (next: VoiceInputState) => {
    voiceStateRef.current = next;
    setVoiceState(next);
  };

  // Initialize shared chunked speech player once
  useEffect(() => {
    const player = createSpeechPlayer((next) => setSpeechState(next));
    speechPlayerRef.current = player;
    const unsub = player.subscribeVoices((voices) => setAvailableVoices(voices));
    return () => {
      unsub();
      player.stop();
      speechPlayerRef.current = null;
    };
  }, []);

  const refreshDevices = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setAudioInputs(mics);
      setVideoInputs(cams);
    } catch {
      // Ignore enumeration errors before permission grant
    }
  };

  const refreshPermissions = async () => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      setCamPerm('unsupported');
      setMicPerm('unsupported');
      return;
    }
    try {
      const camStatus = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      setCamPerm(camStatus.state as MediaPermissionState);
      camStatus.onchange = () => setCamPerm(camStatus.state as MediaPermissionState);
    } catch {
      setCamPerm('unsupported');
    }
    try {
      const micStatus = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      setMicPerm(micStatus.state as MediaPermissionState);
      micStatus.onchange = () => setMicPerm(micStatus.state as MediaPermissionState);
    } catch {
      setMicPerm('unsupported');
    }
  };

  // Sync context and probe device permissions when modal opens
  useEffect(() => {
    if (!open) return;
    if (fixedMode === 'translate') {
      setTab('translate');
    } else if (fixedMode === 'video') {
      setTab(context.initialTab === 'call' ? 'call' : 'video');
    } else if (context.initialTab) {
      setTab(context.initialTab);
    }
    if (context.roomLabel && context.roomLabel !== lastContextRoomRef.current) {
      lastContextRoomRef.current = context.roomLabel;
      setRoomInput(normalizeCallRoomId(context.roomLabel));
    }
    if (context.initialText) {
      setDraftText(context.initialText);
    }
    void refreshPermissions();
    void refreshDevices();

    const onDeviceChange = () => void refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [open, fixedMode, context.roomLabel, context.initialTab, context.initialText]);

  // Real-time multi-user WebRTC room signaling (SSE + Firestore cross-device bridge)
  const guestTag = localPeerIdRef.current.slice(-4).toUpperCase();
  const localDisplayName =
    user?.displayName?.trim() || user?.email?.split('@')[0] || `Agent ${guestTag}`;
  const normalizedRoomKey = normalizeCallRoomId(roomInput || context.roomLabel);
  const callViewActive = open && fixedMode !== 'translate' && (tab === 'call' || tab === 'video');

  useEffect(() => {
    if (!callViewActive) {
      rtcClientRef.current?.destroy();
      rtcClientRef.current = null;
      setRoomRoster([]);
      setRemoteSessions([]);
      return;
    }

    const bridge = user && user.emailVerified ? createFirestoreCallBridge(user) : null;
    const client = new WebRTCRoomClient({
      roomId: normalizedRoomKey,
      localPeerId: localPeerIdRef.current,
      displayName: localDisplayName,
      uid: user?.uid,
      cloudBridge: bridge,
      onRosterChange: (peers) => {
        setRoomRoster(peers);
        const liveCount = 1 + peers.filter((p) => p.inCall).length;
        if (liveCount > peakParticipantsRef.current) {
          peakParticipantsRef.current = liveCount;
        }
      },
      onRemoteStatesChange: (states) => {
        setRemoteSessions(states);
        const liveCount = 1 + states.filter((s) => s.peer.inCall).length;
        if (liveCount > peakParticipantsRef.current) {
          peakParticipantsRef.current = liveCount;
        }
      },
    });
    rtcClientRef.current = client;
    client.start();

    if (inLocalCallRef.current) {
      const currentStream = screenStreamRef.current || mediaStreamRef.current;
      void client.setCallSession({
        inCall: true,
        callType: callModeActiveRef.current,
        stream: currentStream,
        micEnabled: micEnabledRef.current,
        camEnabled: camEnabledRef.current,
        screenSharing: screenSharingRef.current,
      });
    }

    const onBeforeUnload = () => client.sendBeaconLeave();
    window.addEventListener('beforeunload', onBeforeUnload);

    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (rtcClientRef.current === client) {
        rtcClientRef.current = null;
      }
      client.destroy();
    };
  }, [callViewActive, normalizedRoomKey]);

  // Keep peer identity / Firestore bridge synchronized if user signs in mid-session
  useEffect(() => {
    const bridge = user && user.emailVerified ? createFirestoreCallBridge(user) : null;
    rtcClientRef.current?.updateIdentity(localDisplayName, user?.uid, bridge);
  }, [localDisplayName, user]);

  // Attach active MediaStream reliably after <video> mounts or mode switches
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const activeStream = screenSharing ? screenStreamRef.current : mediaStreamRef.current;
    if (activeStream) {
      if (videoEl.srcObject !== activeStream) {
        videoEl.srcObject = activeStream;
      }
      void videoEl.play().catch(() => {});
      const vTrack = activeStream.getVideoTracks()[0];
      setTrackStats(formatTrackStats(vTrack?.getSettings()));
    } else {
      videoEl.srcObject = null;
      setTrackStats('');
    }
  }, [inLocalCall, screenSharing, camEnabled]);

  // Subscribe to recent encrypted call records when authenticated
  useEffect(() => {
    if (!open || !user) {
      setCallRecords([]);
      return;
    }
    const unsub = subscribeToCallRecords(
      (records) => setCallRecords(records),
      () => setCallRecords([])
    );
    return () => unsub();
  }, [open, user]);

  // Call duration timer
  useEffect(() => {
    if (!inLocalCall) return;
    const id = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [inLocalCall]);

  // Cleanup media streams, audio analyser, speech playback, and speech recognition on close/unmount
  useEffect(() => {
    if (!open) {
      stopAllMedia();
      stopListening();
      speechPlayerRef.current?.stop();
    }
    return () => {
      stopAllMedia();
      stopListening();
      speechPlayerRef.current?.stop();
    };
  }, [open]);

  function stopAudioMeter() {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    meterPeakRef.current = 0;
    if (meterBarRef.current) {
      meterBarRef.current.style.width = '0%';
    }
  }

  function startAudioMeter(stream: MediaStream) {
    stopAudioMeter();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(buffer);
        const raw = computeRmsLevel(buffer);
        // Smooth rise & gentle fall so the bar never jitters
        const smoothed = raw > meterPeakRef.current ? raw : meterPeakRef.current * 0.82;
        meterPeakRef.current = smoothed < 1 ? 0 : smoothed;
        if (meterBarRef.current) {
          meterBarRef.current.style.width = `${Math.round(meterPeakRef.current)}%`;
        }
        meterRafRef.current = requestAnimationFrame(tick);
      };
      meterRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Ignore AudioContext restriction errors
    }
  }

  function stopAllMedia() {
    if (activeCallIdRef.current && user) {
      const elapsedSec = activeCallStartedAtRef.current
        ? Math.max(1, Math.round((Date.now() - activeCallStartedAtRef.current) / 1000))
        : callSeconds;
      const doneId = activeCallIdRef.current;
      const participants = Math.max(1, peakParticipantsRef.current);
      activeCallIdRef.current = null;
      activeCallStartedAtRef.current = null;
      void updateCloudCallRecord(doneId, {
        status: 'completed',
        durationSeconds: elapsedSec,
        participantCount: participants,
      });
    }
    peakParticipantsRef.current = 1;
    void rtcClientRef.current?.setCallSession({
      inCall: false,
      callType: callModeActiveRef.current,
      stream: null,
      micEnabled: true,
      camEnabled: false,
      screenSharing: false,
    });
    stopAudioMeter();
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setInLocalCall(false);
    setScreenSharing(false);
    setAutoplayBlocked(false);
    setPinnedPeerId(null);
    setCallSeconds(0);
    setTrackStats('');
  }

  function clearRestartTimer() {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }

  function detachRecognition() {
    clearRestartTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
  }

  function stopListening() {
    wantListeningRef.current = false;
    restartBackoffRef.current = 0;
    detachRecognition();
    setVoiceMode('idle');
    setInterimText('');
  }

  if (!open) return null;

  const roomId = roomInput.trim() || buildConferenceRoomId(context.roomLabel);
  const roomUrl = buildConferenceRoomUrl(roomId, tab === 'call');

  const sourceLangLabel =
    sourceCode === 'auto'
      ? 'Auto-detect'
      : TRANSLATION_LANGUAGES.find((l) => l.code === sourceCode)?.label ?? 'Auto-detect';
  const sourceSpeechLocale = resolveSpeechLocale(sourceCode);
  const targetLangObj =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetCode) ?? TRANSLATION_LANGUAGES[0];
  const matchingVoices = getVoicesForLocale(availableVoices, targetLangObj.speechLocale);
  const isVoiceActive = voiceState === 'listening' || voiceState === 'paused' || voiceState === 'ducked';

  const speakText = (
    text: string,
    locale: string,
    options?: { id?: string; voiceName?: string; duckMic?: boolean }
  ) => {
    const clean = text.trim();
    const player = speechPlayerRef.current;
    if (!clean || !player) return;

    const shouldResumeMic =
      (options?.duckMic ?? true) && wantListeningRef.current && voiceStateRef.current === 'listening';
    if (shouldResumeMic) {
      detachRecognition();
      setVoiceMode('ducked');
      setInterimText('');
    }

    const started = player.play({
      text: clean,
      locale,
      rate: speechRateRef.current,
      voiceName: options?.voiceName ?? (selectedVoiceNameRef.current || undefined),
      id: options?.id,
      onFinish: () => {
        if (wantListeningRef.current && voiceStateRef.current === 'ducked') {
          window.setTimeout(() => {
            if (wantListeningRef.current && voiceStateRef.current === 'ducked') {
              startRecognitionInstance();
            }
          }, 220);
        }
      },
    });

    if (!started && shouldResumeMic) {
      startRecognitionInstance();
    }
  };

  const stopSpeechPlayback = () => {
    speechPlayerRef.current?.stop();
    if (wantListeningRef.current && voiceStateRef.current === 'ducked') {
      startRecognitionInstance();
    }
  };

  const runTranslation = async (textToTranslate: string, speakIfEnabled = false) => {
    const clean = textToTranslate.trim();
    if (!clean) return;
    const activeSrcCode = sourceCodeRef.current;
    const activeTgtCode = targetCodeRef.current;
    const activeSrcLabel =
      activeSrcCode === 'auto'
        ? 'Auto-detect'
        : TRANSLATION_LANGUAGES.find((l) => l.code === activeSrcCode)?.label ?? 'Auto-detect';
    const activeTgtObj =
      TRANSLATION_LANGUAGES.find((l) => l.code === activeTgtCode) ?? TRANSLATION_LANGUAGES[0];

    setTranslating(true);
    setTranslateError(null);
    try {
      const res = await translateTextAi({
        text: clean,
        targetLanguage: activeTgtObj.label,
        sourceLanguage: activeSrcLabel,
      });
      const entry: TranscriptEntry = {
        id: `tr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowIstClock(true),
        sourceLang: res.detectedLanguage,
        targetLang: res.targetLanguage,
        sourceLocale:
          activeSrcCode === 'auto'
            ? findLocaleByLanguageLabel(res.detectedLanguage, resolveSpeechLocale('auto'))
            : resolveSpeechLocale(activeSrcCode),
        targetLocale: activeTgtObj.speechLocale,
        sourceText: clean,
        translatedText: res.translatedText,
      };
      setLatestTranslation(entry);
      setTranscript((prev) => [entry, ...prev].slice(0, 60));
      if (speakIfEnabled && autoSpeakRef.current) {
        speakText(res.translatedText, entry.targetLocale, { id: entry.id, duckMic: true });
      }
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : 'Translation request failed.');
    } finally {
      setTranslating(false);
    }
  };

  const acquireLocalStream = async (
    withVideo: boolean,
    preset: VideoQualityPreset = qualityPreset,
    micId: string = selectedMicId,
    camId: string = selectedCamId
  ): Promise<MediaStream> => {
    const audioConstraints = buildAudioConstraints(micId);
    if (!withVideo) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      } catch (err) {
        const classified = classifyMediaError(err);
        if (!classified.retryWithFallback) throw err;
        // Fallback if the previously selected microphone was unplugged or busy
        return navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(),
          video: false,
        });
      }
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: buildVideoConstraints(preset, camId),
      });
    } catch (err) {
      const classified = classifyMediaError(err);
      if (!classified.retryWithFallback) throw err;
      // Smooth fallback: drop exact device pins & try safe 480p, then bare defaults
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(),
          video: buildFallbackVideoConstraints(),
        });
      } catch {
        return navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      }
    }
  };

  const applyStreamEnhancements = (stream: MediaStream, withVideo: boolean) => {
    const vTrack = stream.getVideoTracks()[0];
    if (vTrack && 'contentHint' in vTrack) {
      try {
        vTrack.contentHint = 'motion';
      } catch {
        // Ignore unsupported contentHint
      }
    }
    const aTrack = stream.getAudioTracks()[0];
    if (aTrack && 'contentHint' in aTrack) {
      try {
        aTrack.contentHint = 'speech';
      } catch {
        // Ignore unsupported contentHint
      }
    }
    setTrackStats(withVideo ? formatTrackStats(vTrack?.getSettings()) : 'Voice HD · 48 kHz');
    if (withVideo && vTrack?.getSettings().deviceId) {
      setSelectedCamId(vTrack.getSettings().deviceId!);
    }
    if (aTrack?.getSettings().deviceId) {
      setSelectedMicId(aTrack.getSettings().deviceId!);
    }
  };

  const startLocalMedia = async (
    withVideo: boolean,
    opts?: { preset?: VideoQualityPreset; micId?: string; camId?: string; silent?: boolean }
  ) => {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError({
        title: 'Camera & microphone unavailable in this view',
        hint: 'Your browser blocked direct device access here. You can still click "Listen / View Only" to hear & view remote callers, or click "Open Room Tab".',
      });
      return;
    }
    setStartingMedia(true);
    try {
      const prevStream = mediaStreamRef.current;
      const stream = await acquireLocalStream(
        withVideo,
        opts?.preset ?? qualityPreset,
        opts?.micId ?? selectedMicId,
        opts?.camId ?? selectedCamId
      );
      // Cleanly replace old tracks only after new stream succeeds (prevents black flicker!)
      prevStream?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = stream;
      applyStreamEnhancements(stream, withVideo);
      const nextMode: RtcCallMode = withVideo ? 'video' : 'voice';
      setCallModeActive(nextMode);
      setMicEnabled(true);
      setCamEnabled(withVideo);
      setInLocalCall(true);
      startAudioMeter(stream);

      const outboundStream = screenSharing && screenStreamRef.current ? screenStreamRef.current : stream;
      if (inLocalCallRef.current && rtcClientRef.current) {
        await rtcClientRef.current.updateLocalMedia({
          stream: outboundStream,
          callType: nextMode,
          micEnabled: true,
          camEnabled: withVideo,
          screenSharing,
        });
      } else if (rtcClientRef.current) {
        await rtcClientRef.current.setCallSession({
          inCall: true,
          callType: nextMode,
          stream: outboundStream,
          micEnabled: true,
          camEnabled: withVideo,
          screenSharing,
        });
      }

      if (user && !opts?.silent && !activeCallIdRef.current) {
        const callId = `call-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
        const resolvedRoom = normalizeCallRoomId(roomInput || context.roomLabel);
        const initialCount = 1 + roomRoster.filter((p) => p.inCall).length;
        peakParticipantsRef.current = Math.max(peakParticipantsRef.current, initialCount);
        activeCallIdRef.current = callId;
        activeCallTypeRef.current = withVideo ? 'video' : 'voice';
        activeCallStartedAtRef.current = Date.now();
        activeCallRoomRef.current = resolvedRoom;
        void logCloudCallRecord(user, {
          callId,
          roomLabel: resolvedRoom,
          callType: withVideo ? 'video' : 'voice',
          status: 'active',
          durationSeconds: 0,
          participantCount: initialCount,
        });
      }
      if (videoRef.current && !screenSharing) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});
      }
      void refreshPermissions();
      void refreshDevices();
      if (!opts?.silent) {
        onNotify(
          withVideo
            ? `Connected ${VIDEO_QUALITY_PRESETS.find((p) => p.id === (opts?.preset ?? qualityPreset))?.label ?? 'HD'} WebRTC video to room ${normalizedRoomKey}.`
            : `Connected WebRTC voice call to room ${normalizedRoomKey}.`
        );
      }
    } catch (err) {
      const info = classifyMediaError(err);
      setMediaError({ title: info.title, hint: info.hint });
      void refreshPermissions();
    } finally {
      setStartingMedia(false);
    }
  };

  const joinListenOnlySession = async () => {
    setMediaError(null);
    setCallModeActive('listen');
    setMicEnabled(false);
    setCamEnabled(false);
    setInLocalCall(true);
    setTrackStats('Listen / View Only');
    if (rtcClientRef.current) {
      await rtcClientRef.current.setCallSession({
        inCall: true,
        callType: 'listen',
        stream: null,
        micEnabled: false,
        camEnabled: false,
        screenSharing: false,
      });
    }
    onNotify(`Joined room ${normalizedRoomKey} in Listen / View Only mode.`);
  };

  const requestPermissionsTest = async () => {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError({
        title: 'Media API unavailable',
        hint: 'Open the app in a standalone HTTPS browser tab to grant camera and microphone permissions.',
      });
      return;
    }

    let micOk = false;
    let camOk = false;
    let lastError: unknown = null;

    try {
      const probe = await navigator.mediaDevices.getUserMedia({
        audio: buildAudioConstraints(),
        video: buildFallbackVideoConstraints(),
      });
      probe.getTracks().forEach((t) => t.stop());
      micOk = true;
      camOk = true;
    } catch {
      try {
        const probe = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: true,
        });
        probe.getTracks().forEach((t) => t.stop());
        micOk = true;
        camOk = true;
      } catch (combinedErr) {
        lastError = combinedErr;
        try {
          const micProbe = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          micProbe.getTracks().forEach((t) => t.stop());
          micOk = true;
        } catch (micErr) {
          lastError = micErr;
        }
        try {
          const camProbe = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
          camProbe.getTracks().forEach((t) => t.stop());
          camOk = true;
        } catch (camErr) {
          if (!lastError) lastError = camErr;
        }
      }
    }

    await refreshPermissions();
    await refreshDevices();

    if (micOk && camOk) {
      onNotify('Camera and microphone permissions unlocked and ready.');
    } else if (micOk || camOk) {
      const readyLabel = micOk ? 'Microphone' : 'Camera';
      const missingLabel = micOk ? 'camera' : 'microphone';
      const info = classifyMediaError(lastError);
      setMediaError({
        title: `${readyLabel} unlocked — ${missingLabel} unavailable`,
        hint: info.hint,
      });
      onNotify(`${readyLabel} unlocked. Check ${missingLabel} access or hardware.`);
    } else {
      const info = classifyMediaError(lastError);
      setMediaError({ title: info.title, hint: info.hint });
    }
  };

  const handleChangeQuality = (nextPreset: VideoQualityPreset) => {
    setQualityPreset(nextPreset);
    if (inLocalCall && camEnabled && !screenSharing) {
      void startLocalMedia(true, { preset: nextPreset, silent: true });
      onNotify(`Switched camera quality to ${VIDEO_QUALITY_PRESETS.find((p) => p.id === nextPreset)?.label ?? nextPreset}.`);
    }
  };

  const handleSwitchDevice = (kind: 'audio' | 'video', deviceId: string) => {
    if (kind === 'audio') {
      setSelectedMicId(deviceId);
      if (inLocalCall) {
        void startLocalMedia(camEnabled, { micId: deviceId, silent: true });
      }
    } else {
      setSelectedCamId(deviceId);
      if (inLocalCall && camEnabled) {
        void startLocalMedia(true, { camId: deviceId, silent: true });
      }
    }
  };

  const toggleMic = () => {
    const stream = mediaStreamRef.current;
    if (!stream || stream.getAudioTracks().length === 0) {
      void startLocalMedia(camEnabled, { silent: true });
      return;
    }
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
    void rtcClientRef.current?.updateLocalMedia({
      stream: screenSharing ? screenStreamRef.current : stream,
      micEnabled: next,
    });
    if (!next && meterBarRef.current) {
      meterBarRef.current.style.width = '0%';
      meterPeakRef.current = 0;
    }
  };

  const toggleCam = () => {
    const stream = mediaStreamRef.current;
    if (!stream || stream.getVideoTracks().length === 0) {
      // Seamlessly upgrade audio-only or listen-only session to video
      void startLocalMedia(true, { silent: true });
      return;
    }
    const tracks = stream.getVideoTracks();
    const next = !camEnabled;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
    void rtcClientRef.current?.updateLocalMedia({
      stream: screenSharing ? screenStreamRef.current : stream,
      camEnabled: next,
      callType: next ? 'video' : 'voice',
    });
  };

  const buildCombinedShareStream = (screenStream: MediaStream): MediaStream => {
    const tracks = [...screenStream.getVideoTracks()];
    const micAudio = mediaStreamRef.current?.getAudioTracks() ?? [];
    for (const at of micAudio) {
      tracks.push(at);
    }
    return new MediaStream(tracks);
  };

  const restoreCameraPreview = () => {
    const baseStream = mediaStreamRef.current;
    if (videoRef.current && baseStream) {
      videoRef.current.srcObject = baseStream;
      void videoRef.current.play().catch(() => {});
    }
    const camTrack = baseStream?.getVideoTracks()[0];
    setTrackStats(camTrack ? formatTrackStats(camTrack.getSettings()) : 'Voice HD · 48 kHz');
    void rtcClientRef.current?.updateLocalMedia({
      stream: baseStream,
      screenSharing: false,
      camEnabled: Boolean(camTrack && camEnabledRef.current),
    });
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      restoreCameraPreview();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError({
        title: 'Screen sharing unavailable',
        hint: 'Use a desktop browser or open the conference room in its own tab.',
      });
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia(buildScreenConstraints());
      const vTrack = screen.getVideoTracks()[0];
      if (vTrack && 'contentHint' in vTrack) {
        try {
          vTrack.contentHint = 'detail';
        } catch {
          // Ignore unsupported contentHint
        }
      }
      const combined = buildCombinedShareStream(screen);
      screenStreamRef.current = combined;
      setScreenSharing(true);
      setTrackStats(formatTrackStats(vTrack?.getSettings()));
      if (videoRef.current) {
        videoRef.current.srcObject = combined;
        void videoRef.current.play().catch(() => {});
      }
      await rtcClientRef.current?.updateLocalMedia({
        stream: combined,
        screenSharing: true,
        callType: 'video',
      });
      vTrack?.addEventListener('ended', () => {
        screenStreamRef.current = null;
        setScreenSharing(false);
        restoreCameraPreview();
      });
    } catch (err) {
      const info = classifyMediaError(err);
      if (info.code !== 'AbortError') {
        setMediaError({ title: 'Screen share stopped or blocked', hint: info.hint });
      }
    }
  };

  const unlockRemoteAudio = () => {
    setSpeakerMuted(false);
    setAutoplayBlocked(false);
    document.querySelectorAll('audio').forEach((el) => {
      el.muted = false;
      void el.play().catch(() => {});
    });
  };

  const startRecognitionInstance = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    detachRecognition();
    try {
      const rec = new Ctor();
      rec.lang = resolveSpeechLocale(sourceCodeRef.current);
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        restartBackoffRef.current = 0;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item[0]?.transcript ?? '';
          if (item.isFinal) {
            const clean = text.trim();
            if (clean) {
              if (autoTranslateRef.current) {
                setDraftText(clean);
                void runTranslation(clean, true);
              } else {
                setDraftText((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
              }
            }
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
      };
      rec.onerror = (ev) => {
        if (ev.error === 'no-speech') return;
        if (ev.error === 'aborted' && voiceStateRef.current !== 'listening') return;
        setTranslateError(formatSpeechError(ev.error));
        if (isSpeechRecognitionFatal(ev.error)) {
          stopListening();
        } else {
          restartBackoffRef.current = Math.min(3000, (restartBackoffRef.current || 300) * 1.8);
        }
      };
      rec.onend = () => {
        if (wantListeningRef.current && voiceStateRef.current === 'listening') {
          clearRestartTimer();
          const wait = restartBackoffRef.current || 220;
          restartTimerRef.current = window.setTimeout(() => {
            if (wantListeningRef.current && voiceStateRef.current === 'listening') {
              startRecognitionInstance();
            }
          }, wait);
        } else if (voiceStateRef.current !== 'paused' && voiceStateRef.current !== 'ducked') {
          setVoiceMode('idle');
          setInterimText('');
        }
      };
      recognitionRef.current = rec;
      rec.start();
      setVoiceMode('listening');
    } catch {
      setTranslateError('Could not start live microphone recognition. Check permissions and retry.');
      stopListening();
    }
  };

  const startVoiceInput = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setTranslateError(
        'Live voice recognition is not supported by this browser. Use Chrome/Edge or type/paste text below.'
      );
      return;
    }
    setTranslateError(null);
    speechPlayerRef.current?.stop();
    wantListeningRef.current = true;
    restartBackoffRef.current = 0;
    startRecognitionInstance();
    onNotify(
      `Live voice input listening (${resolveSpeechLocale(sourceCodeRef.current)} → ${targetLangObj.label}).`
    );
  };

  const pauseVoiceInput = () => {
    if (voiceStateRef.current !== 'listening' && voiceStateRef.current !== 'ducked') return;
    detachRecognition();
    setVoiceMode('paused');
    setInterimText('');
  };

  const resumeVoiceInput = () => {
    if (!wantListeningRef.current) {
      startVoiceInput();
      return;
    }
    setTranslateError(null);
    speechPlayerRef.current?.stop();
    restartBackoffRef.current = 0;
    startRecognitionInstance();
  };

  const handleSourceLanguageChange = (nextCode: string) => {
    setSourceCode(nextCode);
    sourceCodeRef.current = nextCode;
    if (wantListeningRef.current && voiceStateRef.current === 'listening') {
      startRecognitionInstance();
      onNotify(`Switched mic language to ${resolveSpeechLocale(nextCode)}.`);
    }
  };

  const handleTargetLanguageChange = (nextCode: string) => {
    setTargetCode(nextCode);
    targetCodeRef.current = nextCode;
    setSelectedVoiceName('');
    selectedVoiceNameRef.current = '';
  };

  const handleSwapLanguages = () => {
    if (sourceCode === 'auto') {
      onNotify('Select a specific spoken language before swapping.');
      return;
    }
    const prevSource = sourceCode;
    const prevTarget = targetCode;
    setSourceCode(prevTarget);
    setTargetCode(prevSource);
    sourceCodeRef.current = prevTarget;
    targetCodeRef.current = prevSource;
    setSelectedVoiceName('');
    selectedVoiceNameRef.current = '';
    if (wantListeningRef.current && voiceStateRef.current === 'listening') {
      startRecognitionInstance();
    }
  };

  const handleChangeSpeechRate = (nextRate: PlaybackRate) => {
    setSpeechRate(nextRate);
    speechRateRef.current = nextRate;
    speechPlayerRef.current?.setRate(nextRate);
  };

  const renderSpeechPlaybackBar = (compactBar = false) => {
    if (speechState.status === 'idle' && !speechState.error) return null;
    return (
      <div
        className={`rounded-md border border-[#0F4C5C]/25 bg-[#0F4C5C]/5 flex flex-wrap items-center justify-between gap-2 ${
          compactBar ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Volume2
            className={`h-3.5 w-3.5 shrink-0 ${
              speechState.status === 'speaking'
                ? 'text-[#0F4C5C] animate-pulse'
                : 'text-slate-500'
            }`}
          />
          <span className="font-medium text-slate-800 truncate">
            {speechState.error
              ? speechState.error
              : speechState.status === 'paused'
                ? `Paused audio${speechState.totalChunks > 1 ? ` (${speechState.chunkIndex + 1}/${speechState.totalChunks})` : ''}`
                : `Speaking${speechState.totalChunks > 1 ? ` (${speechState.chunkIndex + 1}/${speechState.totalChunks})` : ''}`}
          </span>
        </div>
        {speechState.status !== 'idle' && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                speechState.status === 'paused'
                  ? speechPlayerRef.current?.resume()
                  : speechPlayerRef.current?.pause()
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-800 font-medium"
            >
              {speechState.status === 'paused' ? (
                <>
                  <Play className="h-3 w-3" />
                  Resume
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3" />
                  Pause
                </>
              )}
            </button>
            <button
              type="button"
              onClick={stopSpeechPlayback}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-red-700 font-medium"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          </div>
        )}
      </div>
    );
  };

  const handleCopyRoomLink = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl);
      setCopiedRoom(true);
      onNotify('Copied conference room invite link.');
      window.setTimeout(() => setCopiedRoom(false), 2000);
    } catch {
      onNotify('Could not copy room link.');
    }
  };

  const handleExportTranscript = () => {
    if (transcript.length === 0) return;
    const lines = [
      `Meridian Desk — Live Call & Translation Transcript`,
      `Room: ${roomId}`,
      `Exported: ${nowIstLabel()}`,
      '',
      ...transcript
        .slice()
        .reverse()
        .flatMap((t) => [
          `[${t.timestamp}] ${t.sourceLang}: ${t.sourceText}`,
          `[${t.timestamp}] ${t.targetLang}: ${t.translatedText}`,
          '',
        ]),
    ].join('\n');
    downloadTextFile(`${roomId.toLowerCase()}-transcript.txt`, lines, 'text/plain;charset=utf-8');
    onNotify('Downloaded live translation transcript (.txt).');
  };

  const handleExportTranscriptPdf = () => {
    if (transcript.length === 0) return;
    const ordered = transcript.slice().reverse();
    downloadReportPdf(
      `${roomId.toLowerCase()}-transcript.pdf`,
      `Call & Translation Transcript — Room ${roomId}`,
      [
        {
          heading: 'Session Metadata',
          body: `Room ID: ${roomId}\nEntries: ${ordered.length}\nExported: ${nowIstLabel()}`,
        },
        {
          heading: 'Chronological Transcript',
          body: ordered
            .map(
              (t) =>
                `[${t.timestamp}] ${t.sourceLang}: ${t.sourceText}\n[${t.timestamp}] ${t.targetLang}: ${t.translatedText}`
            )
            .join('\n\n'),
        },
      ],
      'Meridian Desk · Encrypted Comms Transcript'
    );
    onNotify('Downloaded live translation transcript (.pdf).');
  };

  const handleRecordedTranscript = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    setTranslateError(null);
    if (autoTranslateRef.current) {
      setDraftText(clean);
      void runTranslation(clean, true);
    } else {
      setDraftText((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
    }
  };

  const tabOptions =
    fixedMode === 'video'
      ? ([
          { id: 'call', label: 'Voice Call', Icon: Phone },
          { id: 'video', label: 'Video Conf', Icon: Video },
        ] as const)
      : fixedMode === 'translate'
        ? ([] as const)
        : ([
            { id: 'call', label: 'Voice Call', Icon: Phone },
            { id: 'video', label: 'Video Conf', Icon: Video },
            { id: 'translate', label: 'Live Translate', Icon: Languages },
          ] as const);

  return (
    <div
      className={
        embedded
          ? 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5'
          : 'no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4'
      }
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : 'true'}
      aria-label={embedded ? undefined : 'Live Call, Video Conferencing & Translation Hub'}
    >
      <div
        className={
          embedded
            ? 'w-full bg-white rounded-xl border border-[#E2E6EA] shadow-xs overflow-hidden flex flex-col'
            : 'w-full max-w-5xl max-h-[92vh] bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden flex flex-col'
        }
      >
        {/* Executive Header */}
        <div className="bg-[#0B1220] text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              {fixedMode === 'translate' ? (
                <Languages className="h-4 w-4 text-[#6FD0DF] shrink-0" />
              ) : (
                <Radio className="h-4 w-4 text-[#6FD0DF] shrink-0" />
              )}
              <h2 className="font-display text-base font-semibold truncate">
                {fixedMode === 'translate'
                  ? 'Live Voice & Text Translator'
                  : fixedMode === 'video'
                    ? 'Video Conferencing & Voice Calls'
                    : 'Live Call, Video & Translation Hub'}
              </h2>
            </div>
            <p className="font-mono text-[11px] text-slate-300 truncate">
              {fixedMode === 'translate'
                ? 'Cross-browser HD voice transcription, live translation, and speech playback'
                : `Room: ${roomId} · ${1 + roomRoster.length} in room${inLocalCall ? ` · Live ${formatDuration(callSeconds)}` : ''}`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {tabOptions.length > 0 && (
              <div className="inline-flex rounded-lg bg-slate-900 p-1 border border-white/10">
                {tabOptions.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      tab === id
                        ? 'bg-[#0F4C5C] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{label}</span>
                  </button>
                ))}
              </div>
            )}
            {!embedded && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Live Comms Hub"
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#F3F5F8] space-y-4">
          {(tab === 'call' || tab === 'video') && (() => {
            const activeRemoteSessions = remoteSessions.filter((s) => s.peer.inCall);
            const lobbyRemotePeers = roomRoster.filter((p) => !p.inCall);
            const pinnedRemote = pinnedPeerId
              ? activeRemoteSessions.find((s) => s.peer.peerId === pinnedPeerId) ?? null
              : null;
            const otherRemoteSessions = pinnedRemote
              ? activeRemoteSessions.filter((s) => s.peer.peerId !== pinnedRemote.peer.peerId)
              : activeRemoteSessions;
            const totalGridCount = activeRemoteSessions.length + 1;

            return (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Left: Conference Room / Multi-User WebRTC Stage */}
                <div className="lg:col-span-8 space-y-3">
                  {/* Room ID Create, Copy & Join Bar */}
                  <div className="bg-white border border-[#E2E6EA] rounded-xl p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Active Room ID
                        </span>
                        <span
                          data-testid="active-room-code"
                          className="font-mono text-sm font-bold tracking-wider px-2.5 py-1 rounded-md bg-[#0B1220] text-[#6FD0DF] tabular-nums"
                        >
                          {roomInput}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard
                              ?.writeText(roomInput)
                              .then(() => {
                                setCopiedCode(true);
                                onNotify(`Copied room code ${roomInput}`);
                                window.setTimeout(() => setCopiedCode(false), 1800);
                              })
                              .catch(() => onNotify('Could not copy room code.'));
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700"
                        >
                          {copiedCode ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedCode ? 'Copied' : 'Copy Code'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const newCode = generateNumericRoomCode();
                            setRoomInput(newCode);
                            setJoinCodeInput('');
                            void navigator.clipboard?.writeText(newCode).catch(() => {});
                            onNotify(`Created numeric conference Room ID: ${newCode}`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          <Radio className="h-3.5 w-3.5" />
                          Create Room ID
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyRoomLink()}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                        >
                          {copiedRoom ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedRoom ? 'Link Copied' : 'Invite Link'}
                        </button>
                        <a
                          href={roomUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open Tab
                        </a>
                      </div>
                    </div>

                    {/* Join by Numeric Code or Named Room */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = joinCodeInput.trim();
                        if (!trimmed) {
                          onNotify('Enter a 6-digit Room ID (e.g. 482-910) or room name.');
                          return;
                        }
                        const digitsOnly = trimmed.replace(/[-\s]/g, '');
                        if (/^\d+$/.test(digitsOnly) && digitsOnly.length !== 6) {
                          onNotify('Numeric room codes must be 6 digits (e.g. 482-910).');
                          return;
                        }
                        const formatted = formatJoinRoomInput(trimmed);
                        setRoomInput(formatted);
                        setJoinCodeInput('');
                        onNotify(`Joined room ${formatted}. Syncing participants...`);
                      }}
                      className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#E2E6EA]"
                    >
                      <label
                        htmlFor="numeric-join-code"
                        className="text-xs font-medium text-slate-600 whitespace-nowrap"
                      >
                        Join Room Code / Name:
                      </label>
                      <input
                        id="numeric-join-code"
                        type="text"
                        maxLength={48}
                        value={joinCodeInput}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (/^[\d\-\s]*$/.test(raw)) {
                            const digits = raw.replace(/\D/g, '').slice(0, 6);
                            setJoinCodeInput(
                              digits.length > 3 ? `${digits.slice(0, 3)}-${digits.slice(3)}` : digits
                            );
                          } else {
                            setJoinCodeInput(raw);
                          }
                        }}
                        placeholder="482-910 or room name"
                        aria-label="Enter 6-digit room code or room name to join"
                        className="w-56 max-w-full font-mono text-sm font-semibold tracking-wider placeholder:tracking-normal placeholder:font-normal text-center border border-[#E2E6EA] rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C] tabular-nums"
                      />
                      <button
                        type="submit"
                        disabled={!joinCodeInput.trim()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-900 hover:bg-black disabled:opacity-40 text-white text-xs font-semibold transition-colors"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        Join Room
                      </button>
                      <span className="text-[11px] text-slate-500">
                        All teammates entering this same Room ID sync live.
                      </span>
                    </form>

                    {/* Live Room Lobby & Active Participants Strip */}
                    <div
                      data-testid="room-participants-bar"
                      className="pt-2.5 border-t border-[#E2E6EA] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 mr-1">
                          <Users className="h-3.5 w-3.5 text-[#0F4C5C]" />
                          In Room ({1 + roomRoster.length}):
                        </span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 border border-[#E2E6EA] text-[11px] font-medium text-slate-800">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              inLocalCall ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                            }`}
                          />
                          {localDisplayName} (You{inLocalCall ? ` · ${callModeActive === 'listen' ? 'Listening' : 'Live'}` : ''})
                        </span>
                        {roomRoster.map((peer) => (
                          <span
                            key={peer.peerId}
                            data-testid={`roster-peer-${peer.peerId}`}
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                              peer.inCall
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-white border-[#E2E6EA] text-slate-700'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                peer.inCall ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
                              }`}
                            />
                            <span className="truncate max-w-[120px]">{peer.displayName}</span>
                            <span className="text-[10px] opacity-75">
                              {peer.inCall ? (peer.callType === 'voice' ? 'Voice' : peer.callType === 'listen' ? 'Listening' : 'Video') : 'Lobby'}
                            </span>
                          </span>
                        ))}
                      </div>

                      {!inLocalCall && activeRemoteSessions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void startLocalMedia(tab !== 'call')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold animate-pulse"
                        >
                          <Phone className="h-3 w-3" />
                          Join Active Call ({activeRemoteSessions.length} live)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Native Encrypted WebRTC Security Banner */}
                  <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
                    <div className="flex items-center gap-2">
                      <Lock className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                      <span className="font-semibold">Encrypted Peer-to-Peer WebRTC</span>
                      <span className="text-emerald-800/80 hidden sm:inline">
                        DTLS-SRTP · Multi-user mesh
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-800">
                      Auto-purge: {RETENTION_DAYS} days
                    </span>
                  </div>

                  {/* Permission status & quality bar */}
                  <div className="bg-white border border-[#E2E6EA] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
                      <span
                        className={`font-mono px-1.5 py-0.5 rounded border ${
                          camPerm === 'granted'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : camPerm === 'denied'
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        Cam: {camPerm === 'granted' ? 'Allowed' : camPerm === 'denied' ? 'Blocked' : camPerm === 'prompt' ? 'Ask' : 'Ready'}
                      </span>
                      <span
                        className={`font-mono px-1.5 py-0.5 rounded border ${
                          micPerm === 'granted'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : micPerm === 'denied'
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        Mic: {micPerm === 'granted' ? 'Allowed' : micPerm === 'denied' ? 'Blocked' : micPerm === 'prompt' ? 'Ask' : 'Ready'}
                      </span>
                      {(camPerm !== 'granted' || micPerm !== 'granted') && (
                        <button
                          type="button"
                          onClick={() => void requestPermissionsTest()}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#0F4C5C]/30 text-[#0F4C5C] hover:bg-[#0F4C5C]/5 font-medium"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Allow Devices
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-slate-500">Quality</span>
                      <select
                        value={qualityPreset}
                        onChange={(e) => handleChangeQuality(e.target.value as VideoQualityPreset)}
                        aria-label="Video quality preset"
                        className="text-[11px] font-medium border border-[#E2E6EA] rounded px-1.5 py-0.5 bg-[#F8FAFC] text-slate-800"
                      >
                        {VIDEO_QUALITY_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {mediaError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5"
                    >
                      <p className="font-semibold">{mediaError.title}</p>
                      <p className="text-amber-800/90 leading-relaxed">{mediaError.hint}</p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void requestPermissionsTest()}
                          className="px-2.5 py-1 rounded bg-amber-900 text-white text-[11px] font-medium hover:bg-amber-800"
                        >
                          Retry Permissions
                        </button>
                        <button
                          type="button"
                          onClick={() => void joinListenOnlySession()}
                          className="px-2.5 py-1 rounded bg-[#0F4C5C] text-white text-[11px] font-medium hover:bg-[#0A3642]"
                        >
                          Join Listen / View Only
                        </button>
                        <a
                          href={roomUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded border border-amber-400 bg-white text-amber-900 text-[11px] font-medium hover:bg-amber-100/50"
                        >
                          Open Room Tab
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Conference Stage Container */}
                  <div className="rounded-lg overflow-hidden border border-[#E2E6EA] bg-[#0B1220] flex flex-col">
                    {autoplayBlocked && (
                      <div className="bg-amber-500/20 border-b border-amber-400/40 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-100">
                        <span>Browser paused remote call audio until user confirmation.</span>
                        <button
                          type="button"
                          onClick={unlockRemoteAudio}
                          className="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-semibold text-[11px]"
                        >
                          Tap to Enable Audio
                        </button>
                      </div>
                    )}

                    <div className="p-2.5 space-y-2.5 bg-[#0B1220]">
                      {/* Pinned Remote Spotlight if any */}
                      {pinnedRemote && (
                        <RemotePeerTile
                          session={pinnedRemote}
                          speakerMuted={speakerMuted}
                          pinned
                          onTogglePin={(id) => setPinnedPeerId((prev) => (prev === id ? null : id))}
                          onAutoplayBlocked={() => setAutoplayBlocked(true)}
                        />
                      )}

                      <div
                        className={`grid gap-2.5 ${
                          totalGridCount === 1
                            ? 'grid-cols-1'
                            : totalGridCount === 2 && !pinnedRemote
                              ? 'grid-cols-1 md:grid-cols-2'
                              : 'grid-cols-1 sm:grid-cols-2'
                        }`}
                      >
                        {/* Remote Active Participants */}
                        {otherRemoteSessions.map((session) => (
                          <RemotePeerTile
                            key={session.peer.peerId}
                            session={session}
                            speakerMuted={speakerMuted}
                            pinned={false}
                            onTogglePin={(id) => setPinnedPeerId((prev) => (prev === id ? null : id))}
                            onAutoplayBlocked={() => setAutoplayBlocked(true)}
                          />
                        ))}

                        {/* Local Studio Tile */}
                        <div
                          className={`relative w-full rounded-lg overflow-hidden border border-white/10 bg-[#10192B] flex items-center justify-center ${
                            totalGridCount === 1
                              ? 'min-h-[210px] sm:min-h-[260px] sm:aspect-video'
                              : 'min-h-[190px] sm:min-h-0 sm:aspect-video'
                          }`}
                        >
                          <video
                            ref={videoRef}
                            autoPlay
                            muted
                            playsInline
                            className={`w-full h-full object-cover transition-opacity duration-200 ${
                              inLocalCall && (camEnabled || screenSharing)
                                ? 'opacity-100'
                                : 'opacity-0 pointer-events-none absolute'
                            } ${mirrorCam && !screenSharing ? 'scale-x-[-1]' : ''}`}
                          />
                          {inLocalCall && (
                            <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-slate-950/75 text-[#6FD0DF] font-mono text-[10px] border border-white/10">
                              You · {screenSharing ? 'Screen' : callModeActive === 'listen' ? 'Listen-Only' : callModeActive === 'voice' ? 'Voice' : 'Live'}
                              {trackStats ? ` · ${trackStats}` : ''}
                            </span>
                          )}
                          {inLocalCall && camEnabled && !screenSharing && (
                            <button
                              type="button"
                              onClick={() => setMirrorCam((v) => !v)}
                              title="Mirror camera preview"
                              aria-label="Toggle mirror camera"
                              className="absolute top-2.5 right-2.5 p-1.5 rounded bg-slate-950/75 text-white/90 hover:text-white border border-white/10"
                            >
                              <FlipHorizontal2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {(!inLocalCall || (!camEnabled && !screenSharing)) && (
                            <div className="text-center space-y-2 p-5">
                              <div className="h-12 w-12 mx-auto rounded-full bg-[#0F4C5C]/40 border border-[#6FD0DF]/40 flex items-center justify-center">
                                {callModeActive === 'listen' && inLocalCall ? (
                                  <Headphones className="h-5 w-5 text-[#6FD0DF]" />
                                ) : tab === 'call' ? (
                                  <Phone className="h-5 w-5 text-[#6FD0DF]" />
                                ) : (
                                  <Video className="h-5 w-5 text-[#6FD0DF]" />
                                )}
                              </div>
                              <p className="text-sm font-medium text-white">
                                {inLocalCall
                                  ? callModeActive === 'listen'
                                    ? 'Listen & View Only · Connected to room'
                                    : 'Camera off · Audio session active'
                                  : activeRemoteSessions.length > 0
                                    ? `${activeRemoteSessions.length} agent${activeRemoteSessions.length > 1 ? 's' : ''} live in room ${normalizedRoomKey}`
                                    : `Ready in room ${normalizedRoomKey} (${tab === 'call' ? 'Voice' : 'Video'} mode)`}
                              </p>
                              <p className="text-xs text-slate-400 max-w-md mx-auto">
                                {inLocalCall
                                  ? activeRemoteSessions.length > 0
                                    ? `Duration ${formatDuration(callSeconds)} · Synced with ${activeRemoteSessions.length} peer${activeRemoteSessions.length > 1 ? 's' : ''}`
                                    : lobbyRemotePeers.length > 0
                                      ? `${lobbyRemotePeers.length} peer in lobby · Waiting for them to press Start Call`
                                      : `Duration ${formatDuration(callSeconds)} · Waiting for teammates to join ${normalizedRoomKey}`
                                  : 'Press Start Call below so other agents in this room sync audio & video live.'}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Device selectors + live 60fps mic level bar */}
                    <div className="bg-slate-950/90 border-t border-white/10 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                      <div className="flex items-center gap-2 min-w-0">
                        <Mic className="h-3 w-3 text-[#6FD0DF] shrink-0" />
                        <div className="w-20 h-2 rounded-full bg-slate-800 overflow-hidden shrink-0">
                          <div
                            ref={meterBarRef}
                            className="h-full bg-emerald-400 transition-[width] duration-75"
                            style={{ width: '0%' }}
                          />
                        </div>
                        {audioInputs.length > 0 && (
                          <select
                            value={selectedMicId}
                            onChange={(e) => handleSwitchDevice('audio', e.target.value)}
                            aria-label="Select microphone"
                            className="bg-slate-900 border border-white/15 rounded px-1.5 py-0.5 text-[11px] text-slate-200 max-w-[150px] truncate"
                          >
                            <option value="default">Default Mic</option>
                            {audioInputs.map((d, idx) => (
                              <option key={d.deviceId || idx} value={d.deviceId}>
                                {d.label || `Microphone ${idx + 1}`}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      {videoInputs.length > 0 && (
                        <select
                          value={selectedCamId}
                          onChange={(e) => handleSwitchDevice('video', e.target.value)}
                          aria-label="Select camera"
                          className="bg-slate-900 border border-white/15 rounded px-1.5 py-0.5 text-[11px] text-slate-200 max-w-[170px] truncate"
                        >
                          <option value="default">Default Camera</option>
                          {videoInputs.map((d, idx) => (
                            <option key={d.deviceId || idx} value={d.deviceId}>
                              {d.label || `Camera ${idx + 1}`}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {/* Call Action Controls */}
                    <div className="bg-slate-900 border-t border-white/10 px-4 py-3 flex flex-wrap items-center justify-center gap-2">
                      {!inLocalCall ? (
                        <>
                          <button
                            type="button"
                            disabled={startingMedia}
                            onClick={() => void startLocalMedia(false)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium disabled:opacity-60 ${
                              tab === 'call'
                                ? 'bg-[#0F4C5C] hover:bg-[#146478] text-white'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/15'
                            }`}
                          >
                            {startingMedia ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Phone className="h-3.5 w-3.5" />}
                            Start Voice Call
                          </button>
                          <button
                            type="button"
                            disabled={startingMedia}
                            onClick={() => void startLocalMedia(true)}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium disabled:opacity-60 ${
                              tab === 'video'
                                ? 'bg-white text-slate-900 hover:bg-slate-100'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-white/15'
                            }`}
                          >
                            {startingMedia ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Video className="h-3.5 w-3.5" />}
                            Start HD Video Call
                          </button>
                          <button
                            type="button"
                            disabled={startingMedia}
                            onClick={() => void joinListenOnlySession()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-white/10 text-xs font-medium"
                          >
                            <Headphones className="h-3.5 w-3.5 text-[#6FD0DF]" />
                            Listen / View Only
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={toggleMic}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              micEnabled ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-red-600 text-white hover:bg-red-700'
                            }`}
                          >
                            {micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                            {callModeActive === 'listen' ? 'Enable Mic' : micEnabled ? 'Mute' : 'Unmute'}
                          </button>
                          <button
                            type="button"
                            onClick={toggleCam}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              camEnabled ? 'bg-slate-700 text-white hover:bg-slate-600' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {camEnabled ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                            {camEnabled ? 'Stop Cam' : 'Start Cam'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleScreenShare()}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              screenSharing ? 'bg-[#0F4C5C] text-white' : 'bg-slate-700 text-white hover:bg-slate-600'
                            }`}
                          >
                            <MonitorUp className="h-3.5 w-3.5" />
                            {screenSharing ? 'Stop Share' : 'Share Screen'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpeakerMuted((m) => !m)}
                            aria-label={speakerMuted ? 'Unmute call speaker' : 'Mute call speaker'}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              speakerMuted ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-slate-700 text-white hover:bg-slate-600'
                            }`}
                          >
                            {speakerMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                            {speakerMuted ? 'Speaker Off' : 'Speaker On'}
                          </button>
                          <button
                            type="button"
                            onClick={stopAllMedia}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                          >
                            <PhoneOff className="h-3.5 w-3.5" />
                            End
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Recent Call Records (Auto-purged after 5 days) */}
                  <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#F8F9FA] border-b border-[#E2E6EA] flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-[#0F4C5C]" />
                        Recent Call Records
                      </h3>
                      <span className="text-[11px] text-slate-500">
                        Automatically purged from database after {RETENTION_DAYS} days
                      </span>
                    </div>
                    {!user ? (
                      <p className="px-4 py-3 text-xs text-slate-500">
                        Sign in to save encrypted call history across devices. Live multi-user WebRTC calling works right away without signing in.
                      </p>
                    ) : callRecords.length === 0 ? (
                      <p className="px-4 py-3 text-xs text-slate-500">
                        No recent calls logged in the last {RETENTION_DAYS} days.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E2E6EA] max-h-52 overflow-y-auto">
                        {callRecords.slice(0, 12).map((rec) => {
                          const normalizedRecRoom = normalizeCallRoomId(rec.roomLabel);
                          return (
                            <div
                              key={rec.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="font-medium text-slate-900 truncate flex items-center gap-1.5">
                                  {rec.callType === 'voice' ? (
                                    <Phone className="h-3 w-3 text-[#0F4C5C] shrink-0" />
                                  ) : (
                                    <Video className="h-3 w-3 text-[#0F4C5C] shrink-0" />
                                  )}
                                  <span className="font-mono truncate">{normalizedRecRoom}</span>
                                  {rec.participantCount && rec.participantCount > 1 && (
                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                      {rec.participantCount} peers
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {rec.callerName} · {rec.status} · {formatIstDateTime(rec.createdAtIso)}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                                  {rec.durationSeconds ? formatDuration(rec.durationSeconds) : rec.status === 'completed' ? '00:01' : 'Active'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRoomInput(normalizedRecRoom);
                                    setTab(rec.callType === 'voice' ? 'call' : 'video');
                                    onNotify(`Switched to room ${normalizedRecRoom}.`);
                                  }}
                                  className="px-2 py-1 rounded border border-[#E2E6EA] bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-[#0F4C5C]"
                                >
                                  Rejoin
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

              {/* Right: Live Translation Sidecar */}
              <div className="lg:col-span-4 bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Languages className="h-4 w-4 text-[#0F4C5C]" />
                    Live Captions &amp; Translate
                  </h3>
                  <div className="flex items-center gap-2 text-[11px] text-slate-600">
                    <label className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={autoTranslate}
                        onChange={(e) => setAutoTranslate(e.target.checked)}
                      />
                      Auto
                    </label>
                    <label className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={autoSpeak}
                        onChange={(e) => setAutoSpeak(e.target.checked)}
                      />
                      Speak
                    </label>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <select
                    value={sourceCode}
                    onChange={(e) => handleSourceLanguageChange(e.target.value)}
                    aria-label="Spoken source language"
                    className="flex-1 min-w-0 border border-[#E2E6EA] rounded px-2 py-1.5 bg-white"
                  >
                    <option value="auto">Auto ({sourceSpeechLocale})</option>
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSwapLanguages}
                    title="Swap languages"
                    aria-label="Swap languages"
                    className="p-1.5 rounded border border-[#E2E6EA] hover:bg-slate-50 text-slate-600 shrink-0"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                  </button>
                  <select
                    value={targetCode}
                    onChange={(e) => handleTargetLanguageChange(e.target.value)}
                    aria-label="Target translation language"
                    className="flex-1 min-w-0 border border-[#E2E6EA] rounded px-2 py-1.5 bg-white"
                  >
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Reliable HD Voice Recorder (works in every browser & iframe) */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <VoiceRecorderButton
                      label="Record & Translate Voice"
                      languageHint={sourceLangLabel}
                      onTranscript={handleRecordedTranscript}
                      onError={(msg) => setTranslateError(msg)}
                    />
                    {!isVoiceActive ? (
                      <button
                        type="button"
                        onClick={startVoiceInput}
                        title="Optional continuous browser captions (Chrome/Edge)"
                        className="text-[11px] text-[#0F4C5C] hover:underline font-medium"
                      >
                        Live stream mode
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            voiceState === 'paused' ? resumeVoiceInput() : pauseVoiceInput()
                          }
                          className="px-2 py-1 rounded bg-amber-500 text-white text-[10px] font-medium"
                        >
                          {voiceState === 'paused' ? 'Resume' : 'Pause'}
                        </button>
                        <button
                          type="button"
                          onClick={stopListening}
                          className="px-2 py-1 rounded bg-red-600 text-white text-[10px] font-medium"
                        >
                          Stop
                        </button>
                      </div>
                    )}
                  </div>
                  {isVoiceActive && (
                    <p className="text-[10px] font-mono text-slate-500 flex items-center justify-between">
                      <span>
                        {voiceState === 'paused'
                          ? 'Live stream paused'
                          : voiceState === 'ducked'
                            ? 'Mic auto-paused while speaking'
                            : `Live stream · ${sourceSpeechLocale}`}
                      </span>
                      <span>{autoTranslate ? 'Auto-translate ON' : 'Dictate only'}</span>
                    </p>
                  )}
                </div>

                {interimText && (
                  <p className="text-[11px] italic text-slate-600 bg-slate-50 border border-[#E2E6EA] rounded px-2.5 py-1.5">
                    Hearing: {interimText}
                  </p>
                )}

                {renderSpeechPlaybackBar(true)}

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span>Voice speed</span>
                  <div className="inline-flex rounded border border-[#E2E6EA] overflow-hidden">
                    {PLAYBACK_RATES.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handleChangeSpeechRate(rate)}
                        className={`px-1.5 py-0.5 font-mono text-[10px] ${
                          speechRate === rate
                            ? 'bg-[#0F4C5C] text-white'
                            : 'bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {rate}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Type phrase to translate live..."
                    aria-label="Quick phrase to translate"
                    className="flex-1 min-w-0 text-xs border border-[#E2E6EA] rounded px-2.5 py-1.5"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void runTranslation(draftText, true);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={translating || !draftText.trim()}
                    onClick={() => void runTranslation(draftText, true)}
                    className="px-2.5 py-1.5 rounded bg-[#0F4C5C] text-white text-xs font-medium disabled:opacity-60"
                  >
                    {translating ? '...' : 'Go'}
                  </button>
                </div>

                {translateError && (
                  <div role="alert" className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-800">
                    {translateError}
                  </div>
                )}

                <div className="space-y-2 max-h-56 overflow-y-auto desk-scroll">
                  {transcript.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-4">
                      Start the interpreter or type a phrase to see live dual-language captions.
                    </p>
                  ) : (
                    transcript.map((item) => (
                      <div key={item.id} className="p-2.5 rounded bg-[#F8FAFC] border border-[#E2E6EA] space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 font-mono">
                          <span className="truncate">{item.timestamp} · {item.sourceLang} → {item.targetLang}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                speakText(
                                  item.sourceText,
                                  item.sourceLocale || findLocaleByLanguageLabel(item.sourceLang),
                                  { id: `${item.id}-src`, voiceName: '' }
                                )
                              }
                              title="Play original audio"
                              aria-label="Play original audio"
                              className="text-slate-500 hover:text-slate-800"
                            >
                              Orig
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                speakText(
                                  item.translatedText,
                                  item.targetLocale || findLocaleByLanguageLabel(item.targetLang),
                                  { id: item.id, voiceName: '' }
                                )
                              }
                              title="Play translated audio"
                              aria-label="Play translated audio"
                              className="text-[#0F4C5C] hover:underline"
                            >
                              <Volume2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-600">{item.sourceText}</p>
                        <p className="text-slate-900 font-medium">{item.translatedText}</p>
                      </div>
                    ))
                  )}
                </div>

                {transcript.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleExportTranscriptPdf}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 text-[11px] font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10"
                    >
                      <FileDown className="h-3 w-3" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleExportTranscript}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E6EA] text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3 w-3" />
                      Export (.txt)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTranscript([]);
                        setLatestTranslation(null);
                      }}
                      title="Clear transcript"
                      aria-label="Clear transcript"
                      className="px-2 py-1.5 rounded border border-[#E2E6EA] text-[11px] text-slate-500 hover:text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
            );
          })()}

          {tab === 'translate' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={sourceCode}
                      onChange={(e) => handleSourceLanguageChange(e.target.value)}
                      aria-label="Source language"
                      className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2 bg-white"
                    >
                      <option value="auto">Auto-detect (mic: {sourceSpeechLocale})</option>
                      {TRANSLATION_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleSwapLanguages}
                      aria-label="Swap languages"
                      className="p-2 rounded-md border border-[#E2E6EA] hover:bg-slate-50 text-slate-600"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                    </button>
                    <select
                      value={targetCode}
                      onChange={(e) => handleTargetLanguageChange(e.target.value)}
                      aria-label="Target language"
                      className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2 bg-white"
                    >
                      {TRANSLATION_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={autoTranslate}
                        onChange={(e) => setAutoTranslate(e.target.checked)}
                      />
                      Auto-translate speech
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={autoSpeak}
                        onChange={(e) => setAutoSpeak(e.target.checked)}
                      />
                      Auto-speak
                    </label>

                    <VoiceRecorderButton
                      label="Start Voice Input"
                      languageHint={sourceLangLabel}
                      onTranscript={handleRecordedTranscript}
                      onError={(msg) => setTranslateError(msg)}
                    />
                    {!isVoiceActive ? (
                      <button
                        type="button"
                        onClick={startVoiceInput}
                        title="Optional continuous browser captions (Chrome/Edge)"
                        className="px-2.5 py-2 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        Live Stream
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            voiceState === 'paused' ? resumeVoiceInput() : pauseVoiceInput()
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium ${
                            voiceState === 'paused'
                              ? 'bg-[#0F4C5C] hover:bg-[#0A3642] text-white'
                              : 'bg-amber-500 hover:bg-amber-600 text-white'
                          }`}
                        >
                          {voiceState === 'paused' ? (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              Pause
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={stopListening}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-red-600 hover:bg-red-700 text-white"
                        >
                          <Square className="h-3.5 w-3.5" />
                          Stop
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Voice output settings: voice selector + playback speed */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E6EA] text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-700">Output voice:</span>
                    {matchingVoices.length > 0 ? (
                      <select
                        value={selectedVoiceName}
                        onChange={(e) => setSelectedVoiceName(e.target.value)}
                        aria-label="Output voice"
                        className="text-xs border border-[#E2E6EA] rounded px-2 py-1 bg-white max-w-[240px]"
                      >
                        <option value="">Best match ({targetLangObj.speechLocale})</option>
                        {matchingVoices.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name} ({v.lang})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-amber-700">
                        No dedicated {targetLangObj.label} voice installed on this device — using browser default.
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-500">Speed</span>
                    <div className="inline-flex rounded border border-[#E2E6EA] overflow-hidden">
                      {PLAYBACK_RATES.map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => handleChangeSpeechRate(rate)}
                          className={`px-2 py-1 font-mono text-[11px] ${
                            speechRate === rate
                              ? 'bg-[#0F4C5C] text-white'
                              : 'bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {rate}×
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {isVoiceActive && (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-[#E2E6EA] rounded px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          voiceState === 'listening'
                            ? 'bg-emerald-500 animate-pulse'
                            : voiceState === 'ducked'
                              ? 'bg-sky-500'
                              : 'bg-amber-500'
                        }`}
                      />
                      {voiceState === 'paused'
                        ? 'Microphone paused — click Resume Mic to keep speaking.'
                        : voiceState === 'ducked'
                          ? 'Microphone temporarily paused while translated audio plays.'
                          : interimText
                            ? `Hearing: ${interimText}`
                            : `Listening in ${sourceSpeechLocale}...`}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {autoTranslate ? 'Auto-translates on pause' : 'Appends to text box'}
                    </span>
                  </p>
                )}

                {renderSpeechPlaybackBar(false)}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="live-translate-input" className="text-xs font-semibold text-slate-700">
                        Source Text / Spoken Input
                      </label>
                      {draftText.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            speakText(draftText, sourceSpeechLocale, {
                              id: 'draft-src',
                              voiceName: '',
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] text-slate-600 hover:text-slate-900 font-medium"
                        >
                          <Volume2 className="h-3 w-3" />
                          Listen Source
                        </button>
                      )}
                    </div>
                    <textarea
                      id="live-translate-input"
                      rows={7}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Paste foreign intelligence notes, news, source debriefs, or speak with Start Voice Input..."
                      className="w-full text-sm border border-[#E2E6EA] rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={translating || !draftText.trim()}
                        onClick={() => void runTranslation(draftText, true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium"
                      >
                        {translating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Languages className="h-3.5 w-3.5" />
                        )}
                        {translating ? 'Translating...' : 'Translate Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftText('')}
                        className="px-3 py-2 rounded-lg border border-[#E2E6EA] text-xs text-slate-600 hover:bg-slate-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Translated Output ({targetLangObj.label})
                      </span>
                      {latestTranslation && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              speakText(
                                latestTranslation.translatedText,
                                latestTranslation.targetLocale || targetLangObj.speechLocale,
                                { id: latestTranslation.id }
                              )
                            }
                            className="inline-flex items-center gap-1 text-[#0F4C5C] hover:underline font-medium"
                          >
                            {speechState.activeId === latestTranslation.id &&
                            speechState.status !== 'idle' ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" />
                            )}
                            {speechState.activeId === latestTranslation.id &&
                            speechState.status !== 'idle'
                              ? 'Replay'
                              : 'Speak'}
                          </button>
                          {speechState.status !== 'idle' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  speechState.status === 'paused'
                                    ? speechPlayerRef.current?.resume()
                                    : speechPlayerRef.current?.pause()
                                }
                                className="inline-flex items-center gap-1 text-slate-700 hover:underline font-medium"
                              >
                                {speechState.status === 'paused' ? (
                                  <Play className="h-3.5 w-3.5" />
                                ) : (
                                  <Pause className="h-3.5 w-3.5" />
                                )}
                                {speechState.status === 'paused' ? 'Resume' : 'Pause'}
                              </button>
                              <button
                                type="button"
                                onClick={stopSpeechPlayback}
                                className="inline-flex items-center gap-1 text-red-700 hover:underline font-medium"
                              >
                                <Square className="h-3.5 w-3.5" />
                                Stop
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(latestTranslation.translatedText);
                                onNotify('Copied translation.');
                              } catch {
                                onNotify('Clipboard unavailable.');
                              }
                            }}
                            className="inline-flex items-center gap-1 text-slate-700 hover:underline font-medium"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            Copy
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="min-h-[178px] w-full text-sm border border-[#E2E6EA] rounded-lg p-3 bg-[#F8FAFC] text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {latestTranslation
                        ? latestTranslation.translatedText
                        : 'Your live translation will appear here with automatic source detection and voice playback.'}
                    </div>
                    {latestTranslation && (
                      <p className="text-[11px] text-slate-500 font-mono">
                        Detected: {latestTranslation.sourceLang} → {latestTranslation.targetLang} ·{' '}
                        {latestTranslation.timestamp}
                      </p>
                    )}
                  </div>
                </div>

                {translateError && (
                  <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {translateError}
                  </div>
                )}
              </div>

              {transcript.length > 0 && (
                <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Session Translation Log ({transcript.length})
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportTranscriptPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        Export PDF
                      </button>
                      <button
                        type="button"
                        onClick={handleExportTranscript}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E6EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export (.txt)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTranscript([]);
                          setLatestTranslation(null);
                          onNotify('Cleared translation log.');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E6EA] text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear Log
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto desk-scroll">
                    {transcript.map((item) => (
                      <div key={item.id} className="p-3 rounded bg-[#F8FAFC] border border-[#E2E6EA] text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-mono text-[10px] text-slate-400">
                            {item.timestamp} · {item.sourceLang} → {item.targetLang}
                          </p>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                speakText(
                                  item.sourceText,
                                  item.sourceLocale || findLocaleByLanguageLabel(item.sourceLang),
                                  { id: `${item.id}-src`, voiceName: '' }
                                )
                              }
                              className="text-slate-600 hover:text-slate-900 font-medium"
                            >
                              Source Audio
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                speakText(
                                  item.translatedText,
                                  item.targetLocale || findLocaleByLanguageLabel(item.targetLang),
                                  { id: item.id, voiceName: '' }
                                )
                              }
                              className="inline-flex items-center gap-1 text-[#0F4C5C] hover:underline font-medium"
                            >
                              <Volume2 className="h-3 w-3" />
                              Speak
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(item.translatedText);
                                  onNotify('Copied entry translation.');
                                } catch {
                                  onNotify('Clipboard unavailable.');
                                }
                              }}
                              className="text-slate-600 hover:text-slate-900"
                              aria-label="Copy translation entry"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="text-slate-600">{item.sourceText}</p>
                        <p className="text-slate-900 font-medium">{item.translatedText}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
