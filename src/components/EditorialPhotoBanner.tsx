import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { EditorialPhoto } from '../utils/editorialMedia';
import {
  buildTopicImageStorageKey,
  generateTopicImageAi,
  getCachedTopicImage,
  type TopicImagePayload,
  type TopicImageResponse,
} from '../utils/ai';

interface EditorialPhotoBannerProps {
  photo: EditorialPhoto;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  metaRight?: string;
  heightClass?: string;
  className?: string;
  compact?: boolean;
  showCredit?: boolean;
  aiContext?: TopicImagePayload;
  autoGenerateAi?: boolean;
}

/** Deterministic string hash so every distinct topic receives its own unique cartographic plate signature. */
function hashTopic(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function loadBitmap(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode error'));
    img.src = src;
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  focalShiftX = 0
): void {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const targetRatio = targetW / targetH;
  let drawW = targetW;
  let drawH = targetH;
  if (imgRatio > targetRatio) {
    drawH = targetH;
    drawW = targetH * imgRatio;
  } else {
    drawW = targetW;
    drawH = targetW / imgRatio;
  }
  const offsetX = (targetW - drawW) / 2 + focalShiftX;
  const offsetY = (targetH - drawH) / 2;
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

/**
 * Merges and compiles primary geography/subject photography with secondary matter photography
 * via offscreen canvas soft-feathered diagonal composite so each topic has a single cohesive
 * widescreen documentary image.
 */
async function compileMergedDocumentaryPhoto(
  primarySrc: string,
  secondarySrc?: string
): Promise<string> {
  if (typeof document === 'undefined') return primarySrc;
  const primaryImg = await loadBitmap(primarySrc);
  const secondaryImg = secondarySrc ? await loadBitmap(secondarySrc).catch(() => null) : null;

  const W = 1280;
  const H = 560;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return primarySrc;

  // Base full-bleed geography/subject photo with clean documentary grading
  ctx.save();
  ctx.filter = 'contrast(1.04) saturate(0.92)';
  drawCover(ctx, primaryImg, W, H, secondaryImg ? -70 : 0);
  ctx.restore();

  if (secondaryImg) {
    // Prepare right-hand feathered matter photo on an offscreen layer and crossfade cleanly
    const overlay = document.createElement('canvas');
    overlay.width = W;
    overlay.height = H;
    const octx = overlay.getContext('2d');
    if (octx) {
      octx.filter = 'contrast(1.05) saturate(0.88)';
      drawCover(octx, secondaryImg, W, H, 130);
      octx.filter = 'none';
      octx.globalCompositeOperation = 'destination-in';
      const grad = octx.createLinearGradient(W * 0.36, 0, W * 0.72, H * 0.35);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.68)');
      grad.addColorStop(1, 'rgba(0,0,0,0.92)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, W, H);
      ctx.drawImage(overlay, 0, 0);
    }
  }

  // Subtle dark slate editorial edge vignette so white overlay text always stays crisp
  const vig = ctx.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(6, 12, 22, 0.22)');
  vig.addColorStop(0.5, 'rgba(6, 12, 22, 0.14)');
  vig.addColorStop(1, 'rgba(6, 12, 22, 0.56)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  try {
    return canvas.toDataURL('image/jpeg', 0.88);
  } catch {
    return primarySrc;
  }
}

/**
 * Generates a unique, muted institutional cartographic SVG fallback keyed to
 * the exact topic so no two different subjects ever display an identical placeholder.
 */
function TopicCartographicFallback({
  seedText,
  title,
}: {
  seedText: string;
  title: string;
}) {
  const hash = useMemo(() => hashTopic(seedText), [seedText]);
  const hueA = 188 + (hash % 42);
  const hueB = 206 + ((hash >> 5) % 34);
  const cx = 20 + (hash % 60);
  const cy = 22 + ((hash >> 7) % 52);
  const cx2 = 18 + ((hash >> 11) % 66);
  const cy2 = 20 + ((hash >> 15) % 56);
  const rot = (hash % 30) - 15;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden"
      style={{
        background: `linear-gradient(${120 + (hash % 40)}deg, hsl(${hueA} 42% 11%) 0%, hsl(${hueB} 46% 8%) 55%, #060C16 100%)`,
      }}
    >
      <svg
        viewBox="0 0 800 320"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full opacity-40"
      >
        <defs>
          <pattern
            id={`grid-${hash}`}
            width={28 + (hash % 18)}
            height={28 + (hash % 18)}
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${rot})`}
          >
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke={`hsl(${hueA} 45% 58%)`}
              strokeWidth="0.6"
              strokeOpacity="0.28"
            />
          </pattern>
        </defs>
        <rect width="800" height="320" fill={`url(#grid-${hash})`} />
        <g fill="none" stroke={`hsl(${hueA} 52% 62%)`} strokeOpacity="0.32">
          {[42, 78, 118, 162, 210].map((r, idx) => (
            <circle
              key={r}
              cx={cx * 8}
              cy={cy * 3.2}
              r={r + ((hash >> idx) % 18)}
              strokeWidth={idx === 1 ? 1.2 : 0.7}
              strokeDasharray={idx % 2 === 1 ? '6 5' : undefined}
            />
          ))}
          {[55, 110, 175].map((r) => (
            <circle
              key={`b-${r}`}
              cx={cx2 * 8}
              cy={cy2 * 3.2}
              r={r}
              strokeOpacity="0.18"
              strokeWidth="0.8"
            />
          ))}
          <line x1={cx * 8} y1="0" x2={cx * 8} y2="320" strokeDasharray="3 5" strokeOpacity="0.35" />
          <line x1="0" y1={cy * 3.2} x2="800" y2={cy * 3.2} strokeDasharray="3 5" strokeOpacity="0.35" />
        </g>
        <circle cx={cx * 8} cy={cy * 3.2} r="4" fill={`hsl(${hueA} 65% 68%)`} fillOpacity="0.7" />
        <circle cx={cx2 * 8} cy={cy2 * 3.2} r="3" fill="#CBD5E1" fillOpacity="0.5" />
        <line
          x1={cx * 8}
          y1={cy * 3.2}
          x2={cx2 * 8}
          y2={cy2 * 3.2}
          stroke="#5EEAD4"
          strokeOpacity="0.35"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <text
          x="776"
          y="296"
          textAnchor="end"
          fill="#94A3B8"
          fillOpacity="0.28"
          fontSize="11"
          fontFamily="monospace"
        >
          {title.slice(0, 28).toUpperCase()}
        </text>
      </svg>
    </div>
  );
}

/**
 * Institutional documentary photo banner driven by free-tier Gemini Helium query synthesis,
 * Wikimedia Commons & NASA Earth Imagery retrieval, and dual-photo canvas merging so each
 * topic, country, and dispatch receives a distinct topic-merged documentary photograph.
 */
export function EditorialPhotoBanner({
  photo,
  eyebrow,
  title,
  subtitle,
  metaRight,
  heightClass = 'h-40 sm:h-48',
  className = '',
  compact = false,
  showCredit = true,
  aiContext,
  autoGenerateAi = false,
}: EditorialPhotoBannerProps) {
  const aiKey = aiContext ? buildTopicImageStorageKey(aiContext) : '';
  const aiContextRef = useRef(aiContext);
  useEffect(() => {
    aiContextRef.current = aiContext;
  }, [aiContext]);

  const [failed, setFailed] = useState(false);
  const [aiResponse, setAiResponse] = useState<TopicImageResponse | null>(() =>
    aiContext ? getCachedTopicImage(aiContext) : null
  );
  const [mergedPhotoUrl, setMergedPhotoUrl] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Compile dual-photo composite whenever AI payload changes
  useEffect(() => {
    if (!aiResponse?.imageDataUrl) {
      setMergedPhotoUrl(null);
      return;
    }
    let cancelled = false;
    compileMergedDocumentaryPhoto(aiResponse.imageDataUrl, aiResponse.secondaryImageDataUrl)
      .then((merged) => {
        if (!cancelled) setMergedPhotoUrl(merged);
      })
      .catch(() => {
        if (!cancelled) setMergedPhotoUrl(aiResponse.imageDataUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [aiResponse]);

  // Fetch / load topic-matched documentary photos automatically when autoGenerateAi is enabled
  useEffect(() => {
    setFailed(false);
    setAiError('');
    const ctx = aiContextRef.current;
    if (!ctx) {
      setAiResponse(null);
      setAiLoading(false);
      return;
    }

    const cached = getCachedTopicImage(ctx);
    if (cached) {
      setAiResponse(cached);
      setAiLoading(false);
      return;
    }

    setAiResponse(null);

    if (!autoGenerateAi) {
      setAiLoading(false);
      return;
    }

    let cancelled = false;
    setAiLoading(true);
    generateTopicImageAi(ctx)
      .then((res) => {
        if (!cancelled) setAiResponse(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setAiError(err instanceof Error ? err.message : 'Unable to compile topic photo.');
        }
      })
      .finally(() => {
        if (!cancelled) setAiLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [aiKey, autoGenerateAi]);

  const handleCompileAiPhoto = useCallback(
    (forceRegenerate: boolean, e?: React.MouseEvent) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      const ctx = aiContextRef.current;
      if (!ctx || aiLoading) return;
      setAiLoading(true);
      setAiError('');
      generateTopicImageAi({ ...ctx, forceRegenerate })
        .then((res) => {
          setAiResponse(res);
          setFailed(false);
        })
        .catch((err) => {
          setAiError(err instanceof Error ? err.message : 'AI photo compilation failed.');
        })
        .finally(() => {
          setAiLoading(false);
        });
    },
    [aiLoading]
  );

  const aiActiveSrc = mergedPhotoUrl || aiResponse?.imageDataUrl || null;
  const showNonAutoStatic = !aiActiveSrc && Boolean(aiContext) && !autoGenerateAi && !failed;
  const showStaticOnly = !aiActiveSrc && !aiContext && !failed;
  const activeSrc = aiActiveSrc || (showNonAutoStatic || showStaticOnly ? photo.src : null);

  const seedText = `${aiContext?.kind || photo.category}::${aiContext?.title || title || photo.caption}::${aiContext?.region || ''}`;
  const displaySubtitle = aiLoading
    ? 'Compiling & merging topic-matched documentary imagery...'
    : aiResponse?.compiledCaption || subtitle || photo.caption;

  return (
    <figure
      className={`relative w-full overflow-hidden bg-[#08101C] select-none ${heightClass} ${className}`}
    >
      {activeSrc && !failed ? (
        <img
          src={activeSrc}
          alt={aiContext ? `Compiled documentary photograph for ${aiContext.title}` : photo.alt}
          title={aiResponse?.promptUsed || photo.alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <TopicCartographicFallback seedText={seedText} title={aiContext?.title || title || photo.category} />
      )}

      {/* Measured documentary gradient scrim for crisp legibility */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#060C16]/90 via-[#08101C]/40 to-[#08101C]/18"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-r from-[#060C16]/68 via-transparent to-transparent"
      />

      {/* Overlay Typography & Per-Topic AI Image Controls */}
      <figcaption
        className={`relative z-10 h-full flex flex-col justify-between ${
          compact ? 'p-3' : 'p-4 sm:p-5'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-[10px] uppercase tracking-wider text-teal-200/95 drop-shadow-sm truncate">
              {eyebrow || photo.category}
            </span>
            {aiActiveSrc && (
              <span className="hidden sm:inline font-mono text-[8.5px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#08101C]/75 border border-teal-400/35 text-teal-200">
                AI Compiled
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {metaRight && !compact && (
              <span className="font-mono text-[10px] text-slate-200/90 tabular-nums text-right drop-shadow-sm">
                {metaRight}
              </span>
            )}
            {aiContext && (
              <button
                type="button"
                onClick={(e) => handleCompileAiPhoto(Boolean(aiActiveSrc), e)}
                disabled={aiLoading}
                title={
                  aiActiveSrc
                    ? 'Recompile & merge new topic documentary photos'
                    : 'Compile topic-matched documentary photos with AI'
                }
                aria-label={
                  aiActiveSrc
                    ? 'Regenerate AI compiled topic photograph'
                    : 'Compile AI topic photograph'
                }
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-[#08101C]/80 hover:bg-[#0F4C5C]/90 border border-slate-400/30 text-[9.5px] font-mono text-slate-100 disabled:opacity-60 transition-colors"
              >
                {aiLoading ? (
                  <Loader2 className="h-3 w-3 animate-spin text-teal-300" />
                ) : aiActiveSrc ? (
                  <RefreshCw className="h-3 w-3 text-teal-300" />
                ) : (
                  <Sparkles className="h-3 w-3 text-teal-300" />
                )}
                {!compact && (
                  <span>
                    {aiLoading ? 'Compiling' : aiActiveSrc ? 'Regen Photo' : 'Compile Photo'}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            {title && (
              <p
                className={`font-display font-bold text-white leading-tight drop-shadow-sm ${
                  compact ? 'text-sm' : 'text-lg sm:text-xl'
                }`}
              >
                {title}
              </p>
            )}
            <p
              className={`text-slate-200/90 line-clamp-2 drop-shadow-sm ${
                compact ? 'text-[11px] leading-snug' : 'text-xs sm:text-[13px] max-w-2xl'
              }`}
            >
              {displaySubtitle}
            </p>
            {aiError && !compact && (
              <p className="font-mono text-[9.5px] text-amber-200/95 truncate max-w-xl">
                {aiError}
              </p>
            )}
          </div>
          {showCredit && !compact && (
            <span className="hidden sm:inline font-mono text-[9.5px] text-slate-300/75 whitespace-nowrap shrink-0 truncate max-w-[210px]">
              {aiResponse?.attribution || photo.credit}
            </span>
          )}
        </div>
      </figcaption>
    </figure>
  );
}
