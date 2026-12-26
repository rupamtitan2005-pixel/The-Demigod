import { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudOff,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { User } from 'firebase/auth';

export type CloudSyncStatus = 'offline' | 'syncing' | 'synced' | 'error';

interface CloudAuthControlProps {
  user: User | null;
  authReady: boolean;
  syncStatus: CloudSyncStatus;
  lastSyncedLabel: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onPushNow: () => void;
  onPullNow: () => void;
}

export function CloudAuthControl({
  user,
  authReady,
  syncStatus,
  lastSyncedLabel,
  onSignIn,
  onSignOut,
  onPushNow,
  onPullNow,
}: CloudAuthControlProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (!authReady) {
    return (
      <span className="inline-flex items-center px-2 py-2 text-slate-400">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </span>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={onSignIn}
        title="Sign in with Google to sync dossiers across devices"
        aria-label="Sign in with Google for cloud sync"
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
      >
        <LogIn className="h-3.5 w-3.5" />
        <span className="hidden md:inline">Sign In</span>
      </button>
    );
  }

  const label = user.displayName || user.email?.split('@')[0] || 'Analyst';
  const StatusIcon =
    syncStatus === 'syncing'
      ? Loader2
      : syncStatus === 'error'
        ? CloudOff
        : Cloud;

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Account and cloud sync menu"
        className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-xs font-medium text-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        {user.photoURL ? (
          <img
            src={user.photoURL}
            alt={label}
            className="h-5 w-5 rounded-full object-cover shrink-0"
            referrerPolicy="no-referrer"
          />
        ) : (
          <span className="h-5 w-5 rounded-full bg-[#0F4C5C] text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
            {label.slice(0, 1).toUpperCase()}
          </span>
        )}
        <StatusIcon
          className={`h-3.5 w-3.5 ${
            syncStatus === 'syncing'
              ? 'animate-spin text-[#0F4C5C]'
              : syncStatus === 'synced'
                ? 'text-emerald-600'
                : 'text-amber-600'
          }`}
        />
        <span className="hidden xl:inline max-w-[96px] truncate">{label}</span>
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-60 rounded-lg border border-[#DFE4EA] bg-white shadow-lg p-3 z-50 space-y-2.5 text-xs">
          <div className="pb-2 border-b border-[#E2E6EA] space-y-0.5">
            <p className="font-semibold text-slate-900 truncate">{label}</p>
            <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
            <p className="font-mono text-[10px] text-slate-500 pt-1">
              {syncStatus === 'synced'
                ? `Cloud synced${lastSyncedLabel ? ` · ${lastSyncedLabel}` : ''}`
                : syncStatus === 'syncing'
                  ? 'Syncing with cloud...'
                  : syncStatus === 'error'
                    ? 'Sync error — local cache active'
                    : 'Offline — local cache active'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                onPushNow();
                setOpen(false);
              }}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[11px] font-medium"
            >
              <Cloud className="h-3 w-3" />
              Save Cloud
            </button>
            <button
              type="button"
              onClick={() => {
                onPullNow();
                setOpen(false);
              }}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#DFE4EA] bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium"
            >
              <RefreshCw className="h-3 w-3" />
              Pull Cloud
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onSignOut();
              setOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#DFE4EA] text-slate-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50/50 text-[11px] font-medium"
          >
            <LogOut className="h-3 w-3" />
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
