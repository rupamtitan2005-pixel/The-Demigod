export function normalizeAudioMimeType(
  raw?: string | null,
  fallback: string = 'audio/webm'
): string {
  const clean = (raw || '').split(';')[0].trim().toLowerCase();
  const allowed = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
  ]);
  if (allowed.has(clean)) return clean;
  if (clean.includes('mp4') || clean.includes('m4a')) return 'audio/mp4';
  if (clean.includes('ogg')) return 'audio/ogg';
  if (clean.includes('wav')) return 'audio/wav';
  if (clean.includes('aac')) return 'audio/aac';
  return allowed.has(fallback) ? fallback : 'audio/webm';
}

export function pickBestAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore probe errors
    }
  }
  return '';
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio data.'));
    reader.readAsDataURL(blob);
  });
}

export interface TranscribeAudioResult {
  transcript: string;
  generatedAt: string;
}

export async function transcribeAudioAi(payload: {
  audioBase64: string;
  mimeType: string;
  languageHint?: string;
}): Promise<TranscribeAudioResult> {
  const response = await fetch('/api/ai/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as {
    transcript?: string;
    generatedAt?: string;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data?.error || `Voice transcription failed (${response.status}).`);
  }
  return {
    transcript: typeof data.transcript === 'string' ? data.transcript : '',
    generatedAt: data.generatedAt || new Date().toISOString(),
  };
}
