export type VideoQualityPreset = '1080p' | '720p' | '480p';

export interface VideoQualitySpec {
  id: VideoQualityPreset;
  label: string;
  width: number;
  height: number;
  frameRate: number;
}

export const VIDEO_QUALITY_PRESETS: VideoQualitySpec[] = [
  { id: '1080p', label: '1080p HD', width: 1920, height: 1080, frameRate: 30 },
  { id: '720p', label: '720p Smooth', width: 1280, height: 720, frameRate: 30 },
  { id: '480p', label: '480p Saver', width: 854, height: 480, frameRate: 24 },
];

export type MediaPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface ClassifiedMediaError {
  code: string;
  title: string;
  hint: string;
  retryWithFallback: boolean;
}

export function buildAudioConstraints(deviceId?: string): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
  if (deviceId && deviceId !== 'default') {
    constraints.deviceId = { exact: deviceId };
  }
  return constraints;
}

export function buildVideoConstraints(
  preset: VideoQualityPreset,
  deviceId?: string
): MediaTrackConstraints {
  const spec =
    VIDEO_QUALITY_PRESETS.find((p) => p.id === preset) ?? VIDEO_QUALITY_PRESETS[1];
  const constraints: MediaTrackConstraints = {
    width: { ideal: spec.width, max: Math.max(spec.width, 1920) },
    height: { ideal: spec.height, max: Math.max(spec.height, 1080) },
    frameRate: { ideal: spec.frameRate, max: 30 },
  };
  if (deviceId && deviceId !== 'default') {
    constraints.deviceId = { exact: deviceId };
  } else {
    constraints.facingMode = 'user';
  }
  return constraints;
}

export function buildFallbackVideoConstraints(deviceId?: string): MediaTrackConstraints {
  const constraints: MediaTrackConstraints = {
    width: { ideal: 640 },
    height: { ideal: 480 },
    frameRate: { ideal: 24 },
  };
  if (deviceId && deviceId !== 'default') {
    constraints.deviceId = { ideal: deviceId };
  }
  return constraints;
}

export function buildScreenConstraints(): DisplayMediaStreamOptions {
  return {
    video: {
      frameRate: { ideal: 30, max: 30 },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
    audio: false,
  };
}

export function classifyMediaError(error: unknown): ClassifiedMediaError {
  const errObj = error as { name?: string; message?: string } | null;
  const name = errObj?.name || 'Error';

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        code: name,
        title: 'Camera or microphone permission blocked',
        hint: 'Allow camera and microphone access in your browser site settings (lock icon in the address bar), or click "Open Room Tab" if the preview frame blocks permissions.',
        retryWithFallback: false,
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        code: name,
        title: 'No camera or microphone detected',
        hint: 'Connect a webcam/headset or try starting a voice-only session instead.',
        retryWithFallback: false,
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        code: name,
        title: 'Device is busy in another app',
        hint: 'Close other video calls or tabs using your camera or microphone, then click Retry.',
        retryWithFallback: false,
      };
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        code: name,
        title: 'Selected quality or device not supported',
        hint: 'Automatically switching to a compatible resolution.',
        retryWithFallback: true,
      };
    case 'SecurityError':
      return {
        code: name,
        title: 'Secure context required',
        hint: 'Camera and microphone require HTTPS or a standalone browser tab. Use "Open Room Tab" to join directly.',
        retryWithFallback: false,
      };
    default:
      return {
        code: name,
        title: 'Unable to access camera or microphone',
        hint: errObj?.message || 'Check device permissions or open the room in its own tab.',
        retryWithFallback: false,
      };
  }
}

/**
 * Computes a smoothed 0-100 visual level from time-domain PCM byte samples (centered at 128).
 */
export function computeRmsLevel(samples: ArrayLike<number>): number {
  if (!samples || samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = (samples[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Amplify typical speech RMS (~0.02-0.25) cleanly into 0..100 for a responsive meter
  const scaled = Math.min(100, Math.round(rms * 280));
  return scaled < 2 ? 0 : scaled;
}

export function formatTrackStats(settings?: MediaTrackSettings | null): string {
  if (!settings) return '';
  const parts: string[] = [];
  if (settings.width && settings.height) {
    parts.push(`${settings.width}×${settings.height}`);
  }
  if (settings.frameRate) {
    parts.push(`${Math.round(settings.frameRate)} fps`);
  }
  return parts.join(' · ');
}
