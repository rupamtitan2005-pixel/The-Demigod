import { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, FileDown, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getSafeAppUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const parsed = new URL(window.location.origin + '/');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);

  const appUrl = useMemo(() => getSafeAppUrl(), []);

  // Automatically suppress when already running in standalone installed mode
  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setCopied(false);
      setCopyFallback(false);
      setShowGuide(true);
    }
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      setCopyFallback(false);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopyFallback(true);
    }
  };

  const handleDownloadLauncher = () => {
    if (!appUrl) return;
    const safeHref = escapeHtmlAttribute(appUrl);
    const launcherHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="0; url=${safeHref}" />
  <title>Meridian Desk</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
    .card { background: #fff; border: 1px solid #e2e6ea; border-radius: 12px; padding: 28px; max-width: 380px; text-align: center; box-shadow: 0 8px 24px rgba(15,23,42,.08); }
    a { display: inline-block; margin-top: 16px; background: #0f4c5c; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: 600; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1 style="margin:0 0 8px;font-size:20px;">Meridian Desk</h1>
    <p style="margin:0;font-size:13px;color:#475569;line-height:1.5;">Opening your intelligence workbench...</p>
    <a href="${safeHref}">Launch Meridian Desk</a>
  </div>
</body>
</html>`;
    const blob = new Blob([launcherHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Meridian-Desk-Launcher.html';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={isIOS ? 'Install on iPhone or iPad' : 'Install App'}
        className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
      >
        <Download className="h-3.5 w-3.5 text-[#0F4C5C]" />
        <span className="hidden sm:inline">{isIOS ? 'Add to Home' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="w-full max-w-md bg-white border border-[#E2E6EA] rounded-xl shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Meridian Desk icon"
                  className="h-10 w-10 rounded-lg border border-[#E2E6EA] shrink-0"
                />
                <div>
                  <h2 id="install-guide-title" className="font-display text-base font-bold text-slate-900">
                    {isIOS ? 'Install Meridian on iPhone & iPad' : 'Install & Download Meridian Desk'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Free — runs full-screen with offline workspace cache
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {appUrl && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={appUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in Own Tab
                </a>
                <button
                  type="button"
                  onClick={handleDownloadLauncher}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#0F4C5C]" />
                  Download Launcher
                </button>
              </div>
            )}

            {appUrl && (
              <div className="flex items-center gap-2 p-2 rounded-lg bg-slate-50 border border-[#E2E6EA]">
                <input
                  type="text"
                  readOnly
                  value={appUrl}
                  aria-label="Direct app link"
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-slate-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#E2E6EA] bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 shrink-0"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}

            {copyFallback && (
              <p className="text-[11px] text-amber-700">
                Select and copy the link above manually.
              </p>
            )}

            {isIOS ? (
              <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside leading-relaxed">
                <li>Tap <strong>Open in Own Tab</strong> if viewing inside an embedded frame (best in <strong>Safari</strong> on iOS/iPadOS).</li>
                <li>Tap the <strong>Share</strong> icon (square with upward arrow) in the Safari or browser toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong> for full-screen iOS app mode.</li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 leading-relaxed">
                <li>Click <strong>Open in Own Tab</strong> above (browsers block one-click install inside embedded preview frames).</li>
                <li>In Chrome, Edge, or Android, click <strong>Install App</strong> or the browser menu → <strong>Install Meridian Desk</strong> / <strong>Add to Home screen</strong>.</li>
                <li>Or save the <strong>Launcher</strong> file on any phone or computer to open the app in one tap, with all online services and offline data ready.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg border border-[#E2E6EA] bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
