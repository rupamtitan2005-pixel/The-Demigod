import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { autofillEntryAi, type AutofillKind } from '../utils/ai';

interface AiAutofillBarProps {
  kind: AutofillKind;
  placeholder: string;
  context?: string;
  seedPrompt?: string;
  buttonLabel?: string;
  onFill: (fields: Record<string, string | number | string[]>) => void;
  onNotify?: (msg: string) => void;
}

export function AiAutofillBar({
  kind,
  placeholder,
  context,
  seedPrompt = '',
  buttonLabel = 'AI Auto-Fill',
  onFill,
  onNotify,
}: AiAutofillBarProps) {
  const [prompt, setPrompt] = useState(seedPrompt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAutofill = async () => {
    const query = (prompt.trim() || seedPrompt.trim());
    if (query.length < 2) {
      setError('Enter a short name, topic, or note first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await autofillEntryAi({
        kind,
        prompt: query.slice(0, 800),
        context: context?.slice(0, 400),
      });
      onFill(res.fields);
      onNotify?.('Auto-filled form fields — review before saving.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-fill failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-lg border border-[#0F4C5C]/25 bg-[#0F4C5C]/5 p-2.5 space-y-1.5">
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <Sparkles className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={placeholder}
            aria-label={`AI auto-fill prompt for ${kind}`}
            className="flex-1 min-w-0 bg-white text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runAutofill();
              }
            }}
          />
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void runAutofill()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {loading ? 'Filling...' : buttonLabel}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[11px] text-red-700 px-1">
          {error}
        </p>
      )}
    </div>
  );
}
