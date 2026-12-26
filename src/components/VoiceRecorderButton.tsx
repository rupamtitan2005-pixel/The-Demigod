import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, Square, X } from 'lucide-react';
import {
  blobToBase64,
  normalizeAudioMimeType,
  pickBestAudioMimeType,
  transcribeAudioAi,
} from '../utils/audioRecorder';
import { buildAudioConstraints, classifyMediaError, computeRmsLevel } from '../utils/media';

interface VoiceRecorderButtonProps {
  languageHint?: string;
  compact?: boolean;
  label?: string;
  onTranscript: (text: string) => void;
  onError?: (msg: string) => void;
  onRecordingChange?: (recording: boolean) => void;
}

type RecStatus = 'idle' | 'recording' | 'paused' | 'transcribing';

function formatSecs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function VoiceRecorderButton({
  languageHint,
  compact = false,
  label = 'Voice Input',
  onTranscript,
  onError,
  onRecordingChange,
}: VoiceRecorderButtonProps) {
  const [status, setStatus] = useState<RecStatus>('idle');
  const [seconds, setSeconds] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const meterRef = useRef<HTMLDivElement | null>(null);
  const peakRef = useRef(0);

  const stopMeter = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    peakRef.current = 0;
    if (meterRef.current) {
      meterRef.current.style.width = '0%';
    }
  };

  const cleanupStream = () => {
    stopMeter();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  };

  useEffect(() => {
    if (status !== 'recording') return;
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [status]);

  useEffect(() => {
    onRecordingChange?.(status === 'recording' || status === 'paused');
  }, [status, onRecordingChange]);

  useEffect(() => {
    return () => {
      discardRef.current = true;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') {
          recorderRef.current.stop();
        }
      } catch {
        // Ignore stop errors on unmount
      }
      cleanupStream();
    };
  }, []);

  const reportError = (msg: string) => {
    setLocalError(msg);
    onError?.(msg);
  };

  const startMeter = (stream: MediaStream) => {
    stopMeter();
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
        const smoothed = raw > peakRef.current ? raw : peakRef.current * 0.8;
        peakRef.current = smoothed < 1 ? 0 : smoothed;
        if (meterRef.current) {
          meterRef.current.style.width = `${Math.round(peakRef.current)}%`;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Ignore AudioContext restriction errors
    }
  };

  const startRecording = async () => {
    setLocalError(null);
    discardRef.current = false;
    chunksRef.current = [];
    setSeconds(0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      reportError(
        'Audio recording is not available in this browser view. Open in a standalone HTTPS tab or type text.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(),
          video: false,
        });
      } catch (constraintErr) {
        const errName = (constraintErr as { name?: string } | null)?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          throw constraintErr;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
      }
      streamRef.current = stream;

      const mimeType = pickBestAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldDiscard = discardRef.current;
        const preferredFallback = mimeType ? normalizeAudioMimeType(mimeType) : 'audio/webm';
        const rawMime = recorder.mimeType || mimeType || preferredFallback;
        const blobs = chunksRef.current.slice();
        chunksRef.current = [];
        cleanupStream();

        if (shouldDiscard) {
          setStatus('idle');
          setSeconds(0);
          return;
        }

        const blob = new Blob(blobs, { type: rawMime });
        if (blob.size < 250) {
          setStatus('idle');
          setSeconds(0);
          reportError('Recording was too short. Hold and speak a full phrase, then stop.');
          return;
        }

        setStatus('transcribing');
        try {
          const base64 = await blobToBase64(blob);
          const cleanMime = normalizeAudioMimeType(blob.type || rawMime, preferredFallback);
          const res = await transcribeAudioAi({
            audioBase64: base64,
            mimeType: cleanMime,
            languageHint,
          });
          const text = res.transcript.trim();
          if (!text) {
            reportError('No clear speech detected in the recording. Please try speaking closer to the mic.');
          } else {
            onTranscript(text);
          }
        } catch (err) {
          reportError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setStatus('idle');
          setSeconds(0);
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      startMeter(stream);
      setStatus('recording');
    } catch (err) {
      cleanupStream();
      setStatus('idle');
      const classified = classifyMediaError(err);
      reportError(`${classified.title}. ${classified.hint}`);
    }
  };

  const pauseRecording = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'recording') return;
    try {
      rec.pause();
      setStatus('paused');
      if (meterRef.current) meterRef.current.style.width = '0%';
    } catch {
      // Some older browsers lack pause()
    }
  };

  const resumeRecording = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state !== 'paused') return;
    try {
      rec.resume();
      setStatus('recording');
    } catch {
      // Ignore resume error
    }
  };

  const stopAndTranscribe = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') return;
    discardRef.current = false;
    try {
      rec.stop();
    } catch {
      cleanupStream();
      setStatus('idle');
    }
  };

  const cancelRecording = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === 'inactive') {
      cleanupStream();
      setStatus('idle');
      return;
    }
    discardRef.current = true;
    try {
      rec.stop();
    } catch {
      cleanupStream();
      setStatus('idle');
    }
  };

  if (status === 'idle') {
    return (
      <div className="space-y-1">
        <button
          type="button"
          onClick={() => void startRecording()}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1220] hover:bg-slate-800 text-white font-medium whitespace-nowrap transition-colors ${
            compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
          }`}
        >
          <Mic className={compact ? 'h-3 w-3 text-[#6FD0DF]' : 'h-3.5 w-3.5 text-[#6FD0DF]'} />
          {label}
        </button>
        {localError && !onError && (
          <p role="alert" className="text-[11px] text-red-700">
            {localError}
          </p>
        )}
      </div>
    );
  }

  if (status === 'transcribing') {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-lg border border-[#0F4C5C]/25 bg-[#0F4C5C]/5 text-[#0F4C5C] font-medium ${
          compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-2 text-xs'
        }`}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        Transcribing audio...
      </div>
    );
  }

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 ${
        compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full shrink-0 ${
          status === 'recording' ? 'bg-red-600 animate-pulse' : 'bg-amber-500'
        }`}
      />
      <span className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
        {formatSecs(seconds)}
      </span>
      <div className="w-12 h-2 rounded-full bg-red-200/70 overflow-hidden shrink-0">
        <div
          ref={meterRef}
          className="h-full bg-emerald-500 transition-[width] duration-75"
          style={{ width: '0%' }}
        />
      </div>
      <button
        type="button"
        onClick={() => (status === 'paused' ? resumeRecording() : pauseRecording())}
        title={status === 'paused' ? 'Resume recording' : 'Pause recording'}
        aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500 hover:bg-amber-600 text-white font-medium text-[11px]"
      >
        {status === 'paused' ? (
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
        onClick={stopAndTranscribe}
        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white font-medium text-[11px]"
      >
        <Square className="h-3 w-3" />
        Done
      </button>
      <button
        type="button"
        onClick={cancelRecording}
        title="Cancel recording"
        aria-label="Cancel recording"
        className="p-1 rounded text-slate-500 hover:text-red-700 hover:bg-red-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
