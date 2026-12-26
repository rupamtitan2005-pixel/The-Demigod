import { TRANSLATION_LANGUAGES } from './ai';

export type SpeechPlaybackStatus = 'idle' | 'speaking' | 'paused';

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5] as const;
export type PlaybackRate = (typeof PLAYBACK_RATES)[number];

/**
 * Splits long text into natural sentence/clause chunks so browser SpeechSynthesis
 * never silently cuts off after ~15 seconds. Handles Latin, Hindi danda, and CJK punctuation.
 */
export function splitIntoSpeechChunks(text: string, maxChars = 180): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= maxChars) {
      chunks.push(para);
      continue;
    }

    // Split on sentence boundaries while keeping punctuation attached
    const sentences = para.match(/[^.!?।。！？]+[.!?।。！？]*\s*/g) ?? [para];
    let current = '';

    for (const rawSentence of sentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;

      if (sentence.length > maxChars) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        // Split oversized sentences on commas/semicolons or whitespace
        const words = sentence.split(/\s+/);
        let wordBuf = '';
        for (const word of words) {
          if (!wordBuf) {
            wordBuf = word;
          } else if (wordBuf.length + 1 + word.length <= maxChars) {
            wordBuf = `${wordBuf} ${word}`;
          } else {
            chunks.push(wordBuf);
            wordBuf = word;
          }
        }
        if (wordBuf) chunks.push(wordBuf);
        continue;
      }

      if (!current) {
        current = sentence;
      } else if (current.length + 1 + sentence.length <= maxChars) {
        current = `${current} ${sentence}`;
      } else {
        chunks.push(current);
        current = sentence;
      }
    }

    if (current) chunks.push(current);
  }

  return chunks;
}

/**
 * Picks the best matching SpeechSynthesisVoice for a BCP-47 locale, prioritizing
 * an explicit voice name, then exact locale match, then language base prefix.
 */
export function pickBestVoice(
  voices: ReadonlyArray<SpeechSynthesisVoice>,
  locale: string,
  preferredName?: string
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;

  if (preferredName) {
    const exactName = voices.find((v) => v.name === preferredName);
    if (exactName) return exactName;
  }

  const target = (locale || 'en-US').toLowerCase();
  const base = target.split('-')[0];

  const exactMatches = voices.filter((v) => v.lang.toLowerCase() === target);
  if (exactMatches.length > 0) {
    return (
      exactMatches.find((v) => /google|natural|enhanced|premium/i.test(v.name)) ??
      exactMatches.find((v) => !v.localService) ??
      exactMatches[0]
    );
  }

  const prefixMatches = voices.filter((v) => v.lang.toLowerCase().split('-')[0] === base);
  if (prefixMatches.length > 0) {
    return (
      prefixMatches.find((v) => /google|natural|enhanced|premium/i.test(v.name)) ??
      prefixMatches.find((v) => !v.localService) ??
      prefixMatches[0]
    );
  }

  return null;
}

export function getVoicesForLocale(
  voices: ReadonlyArray<SpeechSynthesisVoice>,
  locale: string
): SpeechSynthesisVoice[] {
  const base = (locale || 'en-US').toLowerCase().split('-')[0];
  return voices.filter((v) => v.lang.toLowerCase().split('-')[0] === base);
}

/**
 * Resolves the SpeechRecognition BCP-47 locale for a source language code.
 * Uses the user's browser locale when set to 'auto' instead of hardcoding en-US.
 */
export function resolveSpeechLocale(sourceCode: string, browserLocale?: string): string {
  if (sourceCode && sourceCode !== 'auto') {
    const match = TRANSLATION_LANGUAGES.find((l) => l.code === sourceCode);
    if (match) return match.speechLocale;
  }
  const fallback =
    browserLocale || (typeof navigator !== 'undefined' ? navigator.language : '') || 'en-US';
  return fallback.trim() || 'en-US';
}

/**
 * Maps a detected or stored language label (e.g. "Hindi", "Spanish") back to its speech locale
 * so replaying older transcript entries always uses the right language voice.
 */
export function findLocaleByLanguageLabel(label: string, fallback = 'en-US'): string {
  const clean = (label || '').trim().toLowerCase();
  if (!clean) return fallback;
  const exact = TRANSLATION_LANGUAGES.find(
    (l) => l.label.toLowerCase() === clean || l.code.toLowerCase() === clean
  );
  if (exact) return exact.speechLocale;
  const partial = TRANSLATION_LANGUAGES.find(
    (l) =>
      clean.includes(l.label.toLowerCase().split(' ')[0]) ||
      l.label.toLowerCase().includes(clean)
  );
  return partial ? partial.speechLocale : fallback;
}

export function formatSpeechError(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission is blocked for live voice input. Allow microphone access in browser settings or open in a new tab.';
    case 'audio-capture':
      return 'No microphone input was detected. Check that your microphone or headset is connected.';
    case 'network':
      return 'Voice recognition needs an active network connection. Check your connection and try again.';
    case 'language-not-supported':
      return 'Your browser does not support voice recognition for the selected language. Pick another spoken language or type your text.';
    case 'aborted':
      return 'Voice input stopped. Click Start or Resume to continue.';
    case 'no-speech':
      return 'No speech detected — still listening.';
    default:
      return 'Voice input encountered an error. Click Resume or try typing instead.';
  }
}

export function isSpeechRecognitionFatal(errorCode: string): boolean {
  return (
    errorCode === 'not-allowed' ||
    errorCode === 'service-not-allowed' ||
    errorCode === 'audio-capture' ||
    errorCode === 'language-not-supported'
  );
}

export interface SpeechPlayerState {
  status: SpeechPlaybackStatus;
  chunkIndex: number;
  totalChunks: number;
  activeId: string | null;
  activeText: string;
  usedFallbackVoice: boolean;
  error: string | null;
}

export interface SpeechPlayOptions {
  text: string;
  locale: string;
  rate?: number;
  voiceName?: string;
  id?: string;
  onFinish?: () => void;
}

export interface SpeechPlayer {
  play: (opts: SpeechPlayOptions) => boolean;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  setRate: (rate: number) => void;
  getAvailableVoices: () => SpeechSynthesisVoice[];
  subscribeVoices: (listener: (voices: SpeechSynthesisVoice[]) => void) => () => void;
  getState: () => SpeechPlayerState;
}

/**
 * Chunked, pause/resume-capable SpeechSynthesis controller that works around
 * Chrome's 15-second utterance cutoff, async voice loading, and stuck paused state.
 */
export function createSpeechPlayer(
  onStateChange?: (state: SpeechPlayerState) => void
): SpeechPlayer {
  let state: SpeechPlayerState = {
    status: 'idle',
    chunkIndex: 0,
    totalChunks: 0,
    activeId: null,
    activeText: '',
    usedFallbackVoice: false,
    error: null,
  };

  let chunks: string[] = [];
  let currentLocale = 'en-US';
  let currentRate = 1;
  let currentVoiceName: string | undefined;
  let currentOnFinish: (() => void) | undefined;
  let runToken = 0;

  const getSynth = (): SpeechSynthesis | null => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    return window.speechSynthesis;
  };

  const emit = (patch: Partial<SpeechPlayerState>) => {
    state = { ...state, ...patch };
    onStateChange?.(state);
  };

  const clearQueue = () => {
    runToken += 1;
    chunks = [];
    currentOnFinish = undefined;
    const synth = getSynth();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore cancel errors
      }
    }
  };

  const speakChunk = (index: number, token: number) => {
    const synth = getSynth();
    if (!synth || token !== runToken) return;

    if (index >= chunks.length) {
      const doneCb = currentOnFinish;
      currentOnFinish = undefined;
      chunks = [];
      emit({
        status: 'idle',
        chunkIndex: 0,
        totalChunks: 0,
        activeId: null,
        activeText: '',
      });
      doneCb?.();
      return;
    }

    const voices = synth.getVoices();
    const matchedVoice = pickBestVoice(voices, currentLocale, currentVoiceName);
    const usedFallbackVoice = voices.length > 0 && matchedVoice === null;

    const utter = new SpeechSynthesisUtterance(chunks[index]);
    utter.lang = matchedVoice?.lang || currentLocale;
    if (matchedVoice) {
      utter.voice = matchedVoice;
    }
    utter.rate = Math.min(2, Math.max(0.5, currentRate));

    utter.onstart = () => {
      if (token !== runToken) return;
      emit({
        status: 'speaking',
        chunkIndex: index,
        totalChunks: chunks.length,
        usedFallbackVoice,
        error: null,
      });
    };

    utter.onend = () => {
      if (token !== runToken) return;
      speakChunk(index + 1, token);
    };

    utter.onerror = (ev) => {
      if (token !== runToken) return;
      // Ignore intentional cancels/interrupts
      if (ev.error === 'canceled' || ev.error === 'interrupted') return;
      const doneCb = currentOnFinish;
      currentOnFinish = undefined;
      chunks = [];
      emit({
        status: 'idle',
        chunkIndex: 0,
        totalChunks: 0,
        activeId: null,
        activeText: '',
        error:
          ev.error === 'not-allowed'
            ? 'Audio playback was blocked by the browser. Click Speak again to play.'
            : 'Voice playback failed on this device. Try selecting a different voice or browser.',
      });
      doneCb?.();
    };

    try {
      // Work around Chrome leaving synthesis paused after background tab or cancel
      if (synth.paused) {
        synth.resume();
      }
      synth.speak(utter);
      emit({
        status: 'speaking',
        chunkIndex: index,
        totalChunks: chunks.length,
        usedFallbackVoice,
        error: null,
      });
    } catch {
      const doneCb = currentOnFinish;
      currentOnFinish = undefined;
      chunks = [];
      emit({
        status: 'idle',
        chunkIndex: 0,
        totalChunks: 0,
        activeId: null,
        activeText: '',
        error: 'Unable to start speech synthesis on this browser.',
      });
      doneCb?.();
    }
  };

  return {
    play(opts) {
      const synth = getSynth();
      if (!synth) {
        emit({
          status: 'idle',
          error: 'Voice playback is not supported in this browser.',
        });
        return false;
      }
      const nextChunks = splitIntoSpeechChunks(opts.text);
      if (nextChunks.length === 0) return false;

      clearQueue();
      const token = runToken;
      chunks = nextChunks;
      currentLocale = opts.locale || 'en-US';
      currentRate = opts.rate ?? currentRate;
      currentVoiceName = opts.voiceName || undefined;
      currentOnFinish = opts.onFinish;

      emit({
        status: 'speaking',
        chunkIndex: 0,
        totalChunks: nextChunks.length,
        activeId: opts.id ?? null,
        activeText: opts.text,
        error: null,
      });

      // Short delay after cancel() avoids Chrome dropping the new utterance
      const start = () => {
        if (token === runToken) speakChunk(0, token);
      };
      if (typeof window !== 'undefined') {
        window.setTimeout(start, 40);
      } else {
        start();
      }
      return true;
    },

    pause() {
      const synth = getSynth();
      if (!synth || state.status !== 'speaking') return;
      try {
        synth.pause();
        emit({ status: 'paused' });
      } catch {
        // Ignore pause errors
      }
    },

    resume() {
      const synth = getSynth();
      if (!synth || state.status !== 'paused') return;
      try {
        synth.resume();
        emit({ status: 'speaking' });
      } catch {
        // If browser dropped the utterance while paused, restart current chunk cleanly
        const idx = state.chunkIndex;
        const token = runToken;
        if (chunks[idx]) {
          synth.cancel();
          speakChunk(idx, token);
        }
      }
    },

    stop() {
      clearQueue();
      emit({
        status: 'idle',
        chunkIndex: 0,
        totalChunks: 0,
        activeId: null,
        activeText: '',
        error: null,
      });
    },

    setRate(rate) {
      currentRate = Math.min(2, Math.max(0.5, rate));
      // If actively speaking, smoothly restart current chunk at the new rate
      const synth = getSynth();
      if (synth && (state.status === 'speaking' || state.status === 'paused') && chunks.length > 0) {
        const idx = state.chunkIndex;
        const savedChunks = chunks.slice();
        const savedLocale = currentLocale;
        const savedVoice = currentVoiceName;
        const savedFinish = currentOnFinish;
        const savedId = state.activeId;
        const savedText = state.activeText;
        clearQueue();
        const token = runToken;
        chunks = savedChunks;
        currentLocale = savedLocale;
        currentVoiceName = savedVoice;
        currentOnFinish = savedFinish;
        emit({
          status: 'speaking',
          chunkIndex: idx,
          totalChunks: savedChunks.length,
          activeId: savedId,
          activeText: savedText,
          error: null,
        });
        window.setTimeout(() => {
          if (token === runToken) speakChunk(idx, token);
        }, 40);
      }
    },

    getAvailableVoices() {
      const synth = getSynth();
      return synth ? synth.getVoices() : [];
    },

    subscribeVoices(listener) {
      const synth = getSynth();
      if (!synth) return () => {};
      const handle = () => listener(synth.getVoices());
      handle();
      synth.addEventListener?.('voiceschanged', handle);
      return () => {
        synth.removeEventListener?.('voiceschanged', handle);
      };
    },

    getState() {
      return state;
    },
  };
}
