import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { AiProvenanceMetadata } from '../types/intel';

interface AiDraftNoticeProps {
  meta?: AiProvenanceMetadata;
  isAiGeneratedFallback?: boolean;
  generatedAtFallback?: string;
  compact?: boolean;
  onAcceptReview?: () => void;
  onRejectDraft?: () => void;
}

export function AiDraftNotice({
  meta,
  isAiGeneratedFallback = false,
  generatedAtFallback,
  compact = false,
  onAcceptReview,
  onRejectDraft,
}: AiDraftNoticeProps) {
  const active = meta?.isAiDraft || isAiGeneratedFallback;
  if (!active) return null;

  const status = meta?.reviewStatus ?? 'Pending Human Review';
  const modelLabel = meta?.aiModel || 'gemini-helium';
  const timestamp = meta?.generatedAt || generatedAtFallback;

  if (status === 'Reviewed & Accepted') {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 ${
          compact ? 'py-1.5 text-[11px]' : 'py-2 text-xs'
        } text-emerald-900`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
          <span className="font-semibold">Human Reviewed &amp; Accepted</span>
          <span className="text-emerald-800/80">
            · AI draft ({modelLabel}) verified by {meta?.reviewedBy || 'Analyst'}
            {meta?.reviewedAt ? ` (${meta.reviewedAt})` : ''}
          </span>
        </div>
      </div>
    );
  }

  if (status === 'Rejected') {
    return (
      <div
        className={`flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 ${
          compact ? 'py-1.5 text-[11px]' : 'py-2 text-xs'
        } text-red-900`}
      >
        <AlertTriangle className="h-3.5 w-3.5 text-red-700 shrink-0" />
        <span className="font-semibold">AI Draft Rejected</span>
        <span className="text-red-800">· Do not cite without independent replacement evidence.</span>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50/90 px-3 ${
        compact ? 'py-1.5 text-[11px]' : 'py-2 text-xs'
      } text-amber-950`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Sparkles className="h-3.5 w-3.5 text-amber-700 shrink-0" />
        <div className="min-w-0">
          <span className="font-semibold uppercase tracking-wide text-[10px] text-amber-900 mr-1.5">
            AI Draft — Pending Human Review
          </span>
          <span className="text-amber-900/90">
            Generated via {modelLabel}
            {timestamp ? ` · ${timestamp}` : ''}. Verify sources &amp; claims before formal release.
          </span>
        </div>
      </div>
      {(onAcceptReview || onRejectDraft) && (
        <div className="flex items-center gap-1.5 shrink-0">
          {onAcceptReview && (
            <button
              type="button"
              onClick={onAcceptReview}
              className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <CheckCircle2 className="h-3 w-3" />
              Accept Review
            </button>
          )}
          {onRejectDraft && (
            <button
              type="button"
              onClick={onRejectDraft}
              aria-label="Dismiss AI draft"
              className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
            >
              <X className="h-3 w-3" />
              Reject
            </button>
          )}
        </div>
      )}
    </div>
  );
}
