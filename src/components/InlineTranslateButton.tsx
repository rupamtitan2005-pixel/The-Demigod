import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Languages,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { TRANSLATION_LANGUAGES, translateTextAi } from '../utils/ai';
import {
  createSpeechPlayer,
  PLAYBACK_RATES,
  type PlaybackRate,
  type SpeechPlayer,
  type SpeechPlayerState,
} from '../utils/speech';

interface InlineTranslateButtonProps {
  text: string;
  label?: string;
  compact?: boolean;
  defaultTargetCode?: string;
  onNotify?: (msg: string) => void;
}

export function InlineTranslateButton({
  text,
  label = 'Translate',
  compact = false,
  defaultTargetCode = 'hi',
  onNotify,
}: InlineTranslateButtonProps) {
  const [open, setOpen] = useState(false);
  const [targetCode, setTargetCode] = useState(defaultTargetCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState<PlaybackRate>(1);
  const [result, setResult] = useState<{
    translatedText: string;
    detectedLanguage: string;
    targetLanguage: string;
    targetLocale: string;
  } | null>(null);
  const [speechState, setSpeechState] = useState<SpeechPlayerState>({
    status: 'idle',
    chunkIndex: 0,
    totalChunks: 0,
    activeId: null,
    activeText: '',
    usedFallbackVoice: false,
    error: null,
  });

  const playerRef = useRef<SpeechPlayer | null>(null);

  useEffect(() => {
    setTargetCode(defaultTargetCode);
  }, [defaultTargetCode]);

  useEffect(() => {
    const player = createSpeechPlayer((next) => setSpeechState(next));
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      playerRef.current?.stop();
    }
  }, [open]);

  const selectedLang =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetCode) ?? TRANSLATION_LANGUAGES[0];

  const handleTranslate = async () => {
    const clean = text.trim();
    if (!clean) {
      setError('No text available to translate.');
      return;
    }
    setLoading(true);
    setError(null);
    playerRef.current?.stop();
    try {
      const res = await translateTextAi({
        text: clean.slice(0, 14000),
        targetLanguage: selectedLang.label,
      });
      setResult({
        translatedText: res.translatedText,
        detectedLanguage: res.detectedLanguage,
        targetLanguage: res.targetLanguage,
        targetLocale: selectedLang.speechLocale,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSpeak = () => {
    if (!result || !playerRef.current) return;
    playerRef.current.play({
      text: result.translatedText,
      locale: result.targetLocale,
      rate,
      id: 'inline',
    });
  };

  const handleChangeRate = (nextRate: PlaybackRate) => {
    setRate(nextRate);
    playerRef.current?.setRate(nextRate);
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.translatedText);
      onNotify?.(`Copied ${result.targetLanguage} translation.`);
    } catch {
      onNotify?.('Could not access clipboard.');
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap shrink-0 transition-colors ${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
        }`}
      >
        <Languages className={compact ? 'h-3 w-3 text-[#0F4C5C]' : 'h-3.5 w-3.5 text-[#0F4C5C]'} />
        {label}
      </button>
    );
  }

  return (
    <div className="w-full rounded-md border border-[#0F4C5C]/25 bg-[#F8FAFC] p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
            Translate to
          </span>
          <select
            value={targetCode}
            onChange={(e) => setTargetCode(e.target.value)}
            aria-label="Target language"
            className="text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1"
          >
            {TRANSLATION_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleTranslate()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-[11px] font-medium whitespace-nowrap"
          >
            {loading && <Loader2 className="h-3 w-3 animate-spin" />}
            {loading ? 'Translating...' : result ? 'Re-translate' : 'Translate'}
          </button>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close translation panel"
          className="text-slate-400 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {error && (
        <div role="alert" className="p-2 rounded bg-red-50 border border-red-200 text-red-800">
          {error}
        </div>
      )}

      {speechState.error && (
        <div role="alert" className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">
          {speechState.error}
        </div>
      )}

      {result && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              {result.detectedLanguage} →{' '}
              <strong className="text-slate-800">{result.targetLanguage}</strong>
              {speechState.status !== 'idle' && speechState.totalChunks > 1 && (
                <span className="ml-1.5 font-mono text-[10px]">
                  ({speechState.chunkIndex + 1}/{speechState.totalChunks})
                </span>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSpeak}
                className="inline-flex items-center gap-1 text-[#0F4C5C] hover:underline font-medium"
              >
                {speechState.status !== 'idle' ? (
                  <RotateCcw className="h-3 w-3" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                {speechState.status !== 'idle' ? 'Replay' : 'Speak'}
              </button>
              {speechState.status !== 'idle' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      speechState.status === 'paused'
                        ? playerRef.current?.resume()
                        : playerRef.current?.pause()
                    }
                    className="inline-flex items-center gap-1 text-slate-700 hover:underline font-medium"
                  >
                    {speechState.status === 'paused' ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Pause className="h-3 w-3" />
                    )}
                    {speechState.status === 'paused' ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    onClick={() => playerRef.current?.stop()}
                    className="inline-flex items-center gap-1 text-red-700 hover:underline font-medium"
                  >
                    <Square className="h-3 w-3" />
                    Stop
                  </button>
                </>
              )}
              <div className="inline-flex rounded border border-[#E2E6EA] overflow-hidden">
                {PLAYBACK_RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleChangeRate(r)}
                    className={`px-1.5 py-0.5 font-mono text-[10px] ${
                      rate === r
                        ? 'bg-[#0F4C5C] text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {r}×
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 text-slate-700 hover:underline font-medium"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed bg-white border border-[#E2E6EA] rounded p-2.5">
            {result.translatedText}
          </p>
        </div>
      )}
    </div>
  );
}
