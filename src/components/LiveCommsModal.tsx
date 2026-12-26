import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Languages,
  Loader2,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Radio,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import {
  buildConferenceRoomId,
  buildConferenceRoomUrl,
  TRANSLATION_LANGUAGES,
  translateTextAi,
} from '../utils/ai';
import { downloadTextFile } from '../utils/storage';

export type CommsHubTab = 'call' | 'video' | 'translate';

export interface CommsHubContext {
  roomLabel: string;
  initialTab?: CommsHubTab;
  initialText?: string;
}

interface LiveCommsModalProps {
  open: boolean;
  context: CommsHubContext;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

interface TranscriptEntry {
  id: string;
  timestamp: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  translatedText: string;
}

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

export function LiveCommsModal({
  open,
  context,
  onClose,
  onNotify,
}: LiveCommsModalProps) {
  const [tab, setTab] = useState<CommsHubTab>(context.initialTab ?? 'video');
  const [roomInput, setRoomInput] = useState(() => buildConferenceRoomId(context.roomLabel));
  const [conferenceMode, setConferenceMode] = useState<'studio' | 'room'>('room');
  const [copiedRoom, setCopiedRoom] = useState(false);

  // Local media studio state (getUserMedia + getDisplayMedia)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const [inLocalCall, setInLocalCall] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Live translation & voice interpreter state
  const [sourceCode, setSourceCode] = useState('auto');
  const [targetCode, setTargetCode] = useState('hi');
  const [draftText, setDraftText] = useState(context.initialText ?? '');
  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [latestTranslation, setLatestTranslation] = useState<TranscriptEntry | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Sync context when re-opened for a different case/country/section
  useEffect(() => {
    if (!open) return;
    setTab(context.initialTab ?? 'video');
    setRoomInput(buildConferenceRoomId(context.roomLabel));
    if (context.initialText) {
      setDraftText(context.initialText);
    }
  }, [open, context.roomLabel, context.initialTab, context.initialText]);

  // Call duration timer
  useEffect(() => {
    if (!inLocalCall) return;
    const id = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [inLocalCall]);

  // Cleanup media streams and speech recognition on close/unmount
  useEffect(() => {
    if (!open) {
      stopAllMedia();
      stopListening();
    }
    return () => {
      stopAllMedia();
      stopListening();
    };
  }, [open]);

  function stopAllMedia() {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setInLocalCall(false);
    setScreenSharing(false);
    setCallSeconds(0);
  }

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimText('');
  }

  if (!open) return null;

  const roomId = roomInput.trim() || buildConferenceRoomId(context.roomLabel);
  const roomUrl = buildConferenceRoomUrl(roomId, tab === 'call');

  const sourceLangLabel =
    sourceCode === 'auto'
      ? 'Auto-detect'
      : TRANSLATION_LANGUAGES.find((l) => l.code === sourceCode)?.label ?? 'Auto-detect';
  const sourceSpeechLocale =
    sourceCode === 'auto'
      ? 'en-US'
      : TRANSLATION_LANGUAGES.find((l) => l.code === sourceCode)?.speechLocale ?? 'en-US';
  const targetLangObj =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetCode) ?? TRANSLATION_LANGUAGES[0];

  const speakText = (text: string, locale: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = locale;
    window.speechSynthesis.speak(utter);
  };

  const runTranslation = async (textToTranslate: string, speakIfEnabled = false) => {
    const clean = textToTranslate.trim();
    if (!clean) return;
    setTranslating(true);
    setTranslateError(null);
    try {
      const res = await translateTextAi({
        text: clean,
        targetLanguage: targetLangObj.label,
        sourceLanguage: sourceLangLabel,
      });
      const entry: TranscriptEntry = {
        id: `tr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: new Date().toISOString().slice(11, 19) + 'Z',
        sourceLang: res.detectedLanguage,
        targetLang: res.targetLanguage,
        sourceText: clean,
        translatedText: res.translatedText,
      };
      setLatestTranslation(entry);
      setTranscript((prev) => [entry, ...prev].slice(0, 60));
      if (speakIfEnabled && autoSpeak) {
        speakText(res.translatedText, targetLangObj.speechLocale);
      }
    } catch (err) {
      setTranslateError(err instanceof Error ? err.message : 'Translation request failed.');
    } finally {
      setTranslating(false);
    }
  };

  const startLocalMedia = async (withVideo: boolean) => {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError(
        'Camera/microphone API unavailable in this frame. Open the app in its own tab or use the HD Conference invite link.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: withVideo,
      });
      mediaStreamRef.current = stream;
      setMicEnabled(true);
      setCamEnabled(withVideo);
      setInLocalCall(true);
      setConferenceMode('studio');
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      onNotify(withVideo ? 'Started local video briefing studio.' : 'Started local voice briefing.');
    } catch {
      setMediaError(
        'Permission denied or blocked inside the preview frame. Use "Open Room in New Tab" for full camera & mic access.'
      );
    }
  };

  const toggleMic = () => {
    const stream = mediaStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  };

  const toggleCam = () => {
    const stream = mediaStreamRef.current;
    if (!stream) return;
    const tracks = stream.getVideoTracks();
    if (tracks.length === 0) return;
    const next = !camEnabled;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  };

  const toggleScreenShare = async () => {
    if (screenSharing) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
      if (videoRef.current && mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
      }
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Screen sharing is not supported in this browser or preview frame.');
      return;
    }
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = screen;
      setScreenSharing(true);
      if (videoRef.current) {
        videoRef.current.srcObject = screen;
      }
      screen.getVideoTracks()[0]?.addEventListener('ended', () => {
        setScreenSharing(false);
        if (videoRef.current && mediaStreamRef.current) {
          videoRef.current.srcObject = mediaStreamRef.current;
        }
      });
    } catch {
      setMediaError('Screen share was cancelled or blocked.');
    }
  };

  const toggleLiveInterpreter = () => {
    if (listening) {
      stopListening();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setTranslateError(
        'Live voice recognition is not supported by this browser. Use Chrome/Edge or type/paste text below.'
      );
      return;
    }
    setTranslateError(null);
    try {
      const rec = new Ctor();
      rec.lang = sourceSpeechLocale;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item[0]?.transcript ?? '';
          if (item.isFinal) {
            if (text.trim()) {
              setDraftText(text.trim());
              void runTranslation(text.trim(), true);
            }
          } else {
            interim += text;
          }
        }
        setInterimText(interim.trim());
      };
      rec.onerror = (ev) => {
        setTranslateError(`Microphone capture issue (${ev.error}). Open in its own tab if blocked by preview.`);
        stopListening();
      };
      rec.onend = () => {
        setListening(false);
        setInterimText('');
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
      onNotify(`Live voice interpreter listening (${sourceLangLabel} → ${targetLangObj.label}).`);
    } catch {
      setTranslateError('Could not start live microphone recognition.');
      stopListening();
    }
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
      `Exported: ${new Date().toISOString()}`,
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

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live Call, Video Conferencing & Translation Hub"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-xl shadow-2xl border border-slate-300 overflow-hidden flex flex-col">
        {/* Executive Header */}
        <div className="bg-[#0B1220] text-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#6FD0DF] shrink-0" />
              <h2 className="font-display text-base font-semibold truncate">
                Live Call, Video &amp; Translation Hub
              </h2>
            </div>
            <p className="font-mono text-[11px] text-slate-300 truncate">
              Room: {roomId}
              {inLocalCall ? ` · Live ${formatDuration(callSeconds)}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-900 p-1 border border-white/10">
              {(
                [
                  { id: 'call', label: 'Voice Call', Icon: Phone },
                  { id: 'video', label: 'Video Conf', Icon: Video },
                  { id: 'translate', label: 'Live Translate', Icon: Languages },
                ] as const
              ).map(({ id, label, Icon }) => (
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
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Live Comms Hub"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#F3F5F8] space-y-4">
          {(tab === 'call' || tab === 'video') && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left: Conference Room / Local Studio */}
              <div className="lg:col-span-8 space-y-3">
                <div className="bg-white border border-[#E2E6EA] rounded-lg p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      Room ID
                    </span>
                    <input
                      type="text"
                      value={roomInput}
                      onChange={(e) => setRoomInput(e.target.value)}
                      aria-label="Conference room ID"
                      className="text-xs font-mono border border-[#E2E6EA] rounded px-2.5 py-1.5 min-w-0 flex-1"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyRoomLink()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      {copiedRoom ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedRoom ? 'Copied' : 'Copy Invite'}
                    </button>
                    <a
                      href={roomUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Room Tab
                    </a>
                  </div>
                </div>

                {/* Mode switch */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-md border border-[#E2E6EA] bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setConferenceMode('room')}
                      className={`px-3 py-1.5 text-xs font-medium ${
                        conferenceMode === 'room'
                          ? 'bg-[#0B1220] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Multi-User Conference
                    </button>
                    <button
                      type="button"
                      onClick={() => setConferenceMode('studio')}
                      className={`px-3 py-1.5 text-xs font-medium ${
                        conferenceMode === 'studio'
                          ? 'bg-[#0B1220] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Local Mic/Camera Studio
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Share the Room ID to invite teammates on any device.
                  </p>
                </div>

                {mediaError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900"
                  >
                    {mediaError}
                  </div>
                )}

                {conferenceMode === 'room' ? (
                  <div className="rounded-lg overflow-hidden border border-[#E2E6EA] bg-[#0B1220] aspect-video min-h-[340px] w-full relative">
                    <iframe
                      src={roomUrl}
                      title={`Meridian Desk ${tab === 'call' ? 'Voice Call' : 'Video Conference'} Room`}
                      allow="camera; microphone; fullscreen; display-capture; autoplay"
                      className="w-full h-full border-0"
                    />
                  </div>
                ) : (
                  <div className="rounded-lg overflow-hidden border border-[#E2E6EA] bg-[#0B1220] flex flex-col">
                    <div className="relative aspect-video min-h-[280px] flex items-center justify-center bg-[#0B1220]">
                      <video
                        ref={videoRef}
                        autoPlay
                        muted
                        playsInline
                        className={`w-full h-full object-cover ${inLocalCall && (camEnabled || screenSharing) ? '' : 'hidden'}`}
                      />
                      {(!inLocalCall || (!camEnabled && !screenSharing)) && (
                        <div className="text-center space-y-2 p-6">
                          <div className="h-14 w-14 mx-auto rounded-full bg-[#0F4C5C]/40 border border-[#6FD0DF]/40 flex items-center justify-center">
                            {tab === 'call' ? (
                              <Phone className="h-6 w-6 text-[#6FD0DF]" />
                            ) : (
                              <Video className="h-6 w-6 text-[#6FD0DF]" />
                            )}
                          </div>
                          <p className="text-sm font-medium text-white">
                            {inLocalCall
                              ? 'Camera off · Audio session active'
                              : `Ready for local ${tab === 'call' ? 'voice briefing' : 'video & screen briefing'}`}
                          </p>
                          <p className="text-xs text-slate-400">
                            {inLocalCall
                              ? `Duration ${formatDuration(callSeconds)}`
                              : 'Use the controls below to start microphone, camera, or screen share.'}
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="bg-slate-900 border-t border-white/10 px-4 py-3 flex flex-wrap items-center justify-center gap-2">
                      {!inLocalCall ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void startLocalMedia(false)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146478] text-white text-xs font-medium"
                          >
                            <Phone className="h-3.5 w-3.5" />
                            Start Voice Call
                          </button>
                          <button
                            type="button"
                            onClick={() => void startLocalMedia(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-900 hover:bg-slate-100 text-xs font-medium"
                          >
                            <Video className="h-3.5 w-3.5" />
                            Start Video Call
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={toggleMic}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              micEnabled ? 'bg-slate-700 text-white' : 'bg-red-600 text-white'
                            }`}
                          >
                            {micEnabled ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                            {micEnabled ? 'Mute' : 'Unmute'}
                          </button>
                          <button
                            type="button"
                            onClick={toggleCam}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              camEnabled ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {camEnabled ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                            {camEnabled ? 'Stop Cam' : 'Start Cam'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleScreenShare()}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium ${
                              screenSharing ? 'bg-[#0F4C5C] text-white' : 'bg-slate-700 text-white'
                            }`}
                          >
                            <MonitorUp className="h-3.5 w-3.5" />
                            {screenSharing ? 'Stop Share' : 'Share Screen'}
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
                )}
              </div>

              {/* Right: Live Translation Sidecar */}
              <div className="lg:col-span-4 bg-white border border-[#E2E6EA] rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Languages className="h-4 w-4 text-[#0F4C5C]" />
                    Live Call Captions &amp; Translate
                  </h3>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                    <input
                      type="checkbox"
                      checked={autoSpeak}
                      onChange={(e) => setAutoSpeak(e.target.checked)}
                    />
                    Auto-speak
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <select
                    value={sourceCode}
                    onChange={(e) => setSourceCode(e.target.value)}
                    aria-label="Spoken source language"
                    className="border border-[#E2E6EA] rounded px-2 py-1.5 bg-white"
                  >
                    <option value="auto">Auto-detect</option>
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={targetCode}
                    onChange={(e) => setTargetCode(e.target.value)}
                    aria-label="Target translation language"
                    className="border border-[#E2E6EA] rounded px-2 py-1.5 bg-white"
                  >
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={toggleLiveInterpreter}
                  className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                    listening
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-[#0B1220] hover:bg-slate-800 text-white'
                  }`}
                >
                  {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-[#6FD0DF]" />}
                  {listening ? 'Stop Live Interpreter' : 'Start Live Voice Interpreter'}
                </button>

                {interimText && (
                  <p className="text-[11px] italic text-slate-500 bg-slate-50 border border-[#E2E6EA] rounded px-2.5 py-1.5">
                    Listening: {interimText}
                  </p>
                )}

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
                    disabled={translating}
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

                <div className="space-y-2 max-h-60 overflow-y-auto desk-scroll">
                  {transcript.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-4">
                      Start the interpreter or type a phrase to see live dual-language captions.
                    </p>
                  ) : (
                    transcript.map((item) => (
                      <div key={item.id} className="p-2.5 rounded bg-[#F8FAFC] border border-[#E2E6EA] space-y-1 text-xs">
                        <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                          <span>{item.timestamp} · {item.sourceLang} → {item.targetLang}</span>
                          <button
                            type="button"
                            onClick={() => speakText(item.translatedText, targetLangObj.speechLocale)}
                            aria-label="Play translated audio"
                            className="text-[#0F4C5C] hover:underline"
                          >
                            <Volume2 className="h-3 w-3" />
                          </button>
                        </div>
                        <p className="text-slate-600">{item.sourceText}</p>
                        <p className="text-slate-900 font-medium">{item.translatedText}</p>
                      </div>
                    ))
                  )}
                </div>

                {transcript.length > 0 && (
                  <button
                    type="button"
                    onClick={handleExportTranscript}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E6EA] text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3 w-3" />
                    Export Call Transcript (.txt)
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'translate' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={sourceCode}
                      onChange={(e) => setSourceCode(e.target.value)}
                      aria-label="Source language"
                      className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2 bg-white"
                    >
                      <option value="auto">Auto-detect language</option>
                      {TRANSLATION_LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (sourceCode !== 'auto') {
                          const prev = sourceCode;
                          setSourceCode(targetCode);
                          setTargetCode(prev);
                        }
                      }}
                      aria-label="Swap languages"
                      className="p-2 rounded-md border border-[#E2E6EA] hover:bg-slate-50 text-slate-600"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                    </button>
                    <select
                      value={targetCode}
                      onChange={(e) => setTargetCode(e.target.value)}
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
                        checked={autoSpeak}
                        onChange={(e) => setAutoSpeak(e.target.checked)}
                      />
                      Auto-speak translation
                    </label>
                    <button
                      type="button"
                      onClick={toggleLiveInterpreter}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium ${
                        listening
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'bg-[#0B1220] text-white hover:bg-slate-800'
                      }`}
                    >
                      {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-[#6FD0DF]" />}
                      {listening ? 'Stop Mic' : 'Live Voice Input'}
                    </button>
                  </div>
                </div>

                {interimText && (
                  <p className="text-xs italic text-slate-500 bg-slate-50 border border-[#E2E6EA] rounded px-3 py-2">
                    Hearing: {interimText}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label htmlFor="live-translate-input" className="text-xs font-semibold text-slate-700">
                      Source Text / Spoken Input
                    </label>
                    <textarea
                      id="live-translate-input"
                      rows={7}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Paste foreign intelligence notes, news, source debriefs, or speak with Live Voice Input..."
                      className="w-full text-sm border border-[#E2E6EA] rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                    />
                    <div className="flex items-center gap-2">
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
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Translated Output ({targetLangObj.label})
                      </span>
                      {latestTranslation && (
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              speakText(latestTranslation.translatedText, targetLangObj.speechLocale)
                            }
                            className="inline-flex items-center gap-1 text-[#0F4C5C] hover:underline font-medium"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                            Speak
                          </button>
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
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Session Translation Log ({transcript.length})
                    </h3>
                    <button
                      type="button"
                      onClick={handleExportTranscript}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#E2E6EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export (.txt)
                    </button>
                  </div>
                  <div className="space-y-2 max-h-56 overflow-y-auto desk-scroll">
                    {transcript.map((item) => (
                      <div key={item.id} className="p-3 rounded bg-[#F8FAFC] border border-[#E2E6EA] text-xs space-y-1">
                        <p className="font-mono text-[10px] text-slate-400">
                          {item.timestamp} · {item.sourceLang} → {item.targetLang}
                        </p>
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
