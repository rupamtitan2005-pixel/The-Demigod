import { useState } from 'react';
import { X } from 'lucide-react';
import type { CasePriority } from '../types/intel';
import { AiAutofillBar } from './AiAutofillBar';

interface NewCaseModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string, region: string, priority: CasePriority, summary: string) => void;
}

export function NewCaseModal({ open, onClose, onCreate }: NewCaseModalProps) {
  const [title, setTitle] = useState('');
  const [region, setRegion] = useState('');
  const [priority, setPriority] = useState<CasePriority>('Elevated');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !region.trim()) {
      setError('Enter both a case title and a target region.');
      return;
    }
    onCreate(
      title.trim(),
      region.trim(),
      priority,
      summary.trim() || 'Active open-source and geospatial investigation.'
    );
    setTitle('');
    setRegion('');
    setPriority('Elevated');
    setSummary('');
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-case-title"
    >
      <div className="bg-white border border-[#E2E6EA] rounded-xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center justify-between">
          <h2 id="new-case-title" className="font-display text-base font-semibold text-slate-900">
            Create New Investigation Case
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <AiAutofillBar
            kind="case"
            placeholder="Describe case (e.g. Red Sea cable disruption)..."
            seedPrompt={title}
            onFill={(f) => {
              if (typeof f.title === 'string') setTitle(f.title);
              if (typeof f.region === 'string') setRegion(f.region);
              if (f.priority === 'High' || f.priority === 'Elevated' || f.priority === 'Routine') {
                setPriority(f.priority);
              }
              if (typeof f.summary === 'string') setSummary(f.summary);
              setError(null);
            }}
          />
          {error && (
            <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
              {error}
            </p>
          )}
          <div>
            <label htmlFor="case-title" className="block text-xs font-medium text-slate-700 mb-1">
              Case Title
            </label>
            <input
              id="case-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Panama Canal Drought Transit Review"
              className="w-full text-sm border border-[#E2E6EA] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              autoFocus
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="case-region" className="block text-xs font-medium text-slate-700 mb-1">
                Region
              </label>
              <input
                id="case-region"
                type="text"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                placeholder="e.g., Panama / Americas"
                className="w-full text-sm border border-[#E2E6EA] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
            </div>
            <div>
              <label htmlFor="case-priority" className="block text-xs font-medium text-slate-700 mb-1">
                Priority
              </label>
              <select
                id="case-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as CasePriority)}
                className="w-full text-sm bg-white border border-[#E2E6EA] rounded-lg px-2.5 py-2"
              >
                <option value="High">High</option>
                <option value="Elevated">Elevated</option>
                <option value="Routine">Routine</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="case-summary" className="block text-xs font-medium text-slate-700 mb-1">
              Scope &amp; Summary
            </label>
            <textarea
              id="case-summary"
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Key research questions, imagery targets, and expected outputs..."
              className="w-full text-sm border border-[#E2E6EA] rounded-lg px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
          </div>
          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#E2E6EA] text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-sm font-medium"
            >
              Create Case
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
