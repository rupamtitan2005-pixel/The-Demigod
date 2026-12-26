import { useState } from 'react';
import type { AgentProfile } from '../types/intel';

interface AvatarProps {
  agent: AgentProfile;
  size?: 'sm' | 'md' | 'lg';
  darkSurface?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
};

export function Avatar({ agent, size = 'md', darkSurface = false }: AvatarProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full bg-[#0F4C5C] text-white font-semibold flex items-center justify-center`}
        aria-label={agent.name}
      >
        {agent.initials}
      </div>
    );
  }

  return (
    <img
      src={agent.avatarUrl}
      alt={agent.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover object-top ${
        darkSurface
          ? 'bg-slate-800 border border-white/15'
          : 'bg-slate-200 border border-slate-200'
      }`}
    />
  );
}
