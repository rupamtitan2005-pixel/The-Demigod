import { useCallback, useEffect, useRef, useState } from 'react';

interface MeridianLogoProps {
  className?: string;
  label?: string;
  interactive?: boolean;
}

interface TiltState {
  rx: number;
  ry: number;
  glowX: number;
  glowY: number;
}

const DEFAULT_TILT: TiltState = { rx: 0, ry: 0, glowX: 50, glowY: 36 };

export function MeridianLogo({
  className = 'h-10 w-10',
  label = 'Meridian Desk mark',
  interactive = true,
}: MeridianLogoProps) {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const draggingRef = useRef<{ active: boolean; startX: number; startY: number; baseRx: number; baseRy: number }>({
    active: false,
    startX: 0,
    startY: 0,
    baseRx: 0,
    baseRy: 0,
  });
  const boostTimerRef = useRef<number | null>(null);

  const [hovered, setHovered] = useState(false);
  const [tilt, setTilt] = useState<TiltState>(DEFAULT_TILT);
  const [spinBoost, setSpinBoost] = useState(0);

  useEffect(() => {
    return () => {
      if (boostTimerRef.current !== null) {
        window.clearTimeout(boostTimerRef.current);
      }
    };
  }, []);

  const updateFromPointer = useCallback((clientX: number, clientY: number) => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1));
    setTilt({
      rx: -ny * 28,
      ry: nx * 32,
      glowX: 50 + nx * 36,
      glowY: 50 + ny * 36,
    });
  }, []);

  const handlePointerEnter = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    setHovered(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    if (draggingRef.current.active) {
      const dx = e.clientX - draggingRef.current.startX;
      const dy = e.clientY - draggingRef.current.startY;
      setTilt({
        rx: Math.max(-55, Math.min(55, draggingRef.current.baseRx - dy * 0.9)),
        ry: Math.max(-65, Math.min(65, draggingRef.current.baseRy + dx * 0.9)),
        glowX: Math.max(12, Math.min(88, 50 + dx * 0.6)),
        glowY: Math.max(12, Math.min(88, 50 + dy * 0.6)),
      });
      return;
    }
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    draggingRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      baseRx: tilt.rx,
      baseRy: tilt.ry,
    };
    setHovered(true);
  };

  const handlePointerUp = () => {
    draggingRef.current.active = false;
  };

  const handlePointerLeave = () => {
    if (!interactive) return;
    draggingRef.current.active = false;
    setHovered(false);
    setTilt(DEFAULT_TILT);
  };

  const handleClick = () => {
    if (!interactive) return;
    // Brief tactile 360° gyroscopic pulse without intercepting parent button navigation
    setSpinBoost((prev) => prev + 360);
    if (boostTimerRef.current !== null) window.clearTimeout(boostTimerRef.current);
    boostTimerRef.current = window.setTimeout(() => {
      boostTimerRef.current = null;
    }, 900);
  };

  const activeTransform = hovered
    ? `rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${(tilt.ry + spinBoost).toFixed(1)}deg) scale3d(1.12, 1.12, 1.12)`
    : `rotateY(${spinBoost}deg)`;

  return (
    <span
      ref={rootRef}
      role="img"
      aria-label={label}
      data-testid="meridian-logo"
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      onClick={handleClick}
      className={`meridian-scene-3d relative inline-flex items-center justify-center shrink-0 select-none ${
        hovered ? 'meridian-interactive-hover' : ''
      } ${interactive ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
    >
      {/* Interactive 3D Stage */}
      <span
        className={`meridian-stage-3d relative w-full h-full block transition-transform ${
          hovered && !draggingRef.current.active
            ? 'duration-150 ease-out'
            : 'duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'
        }`}
        style={{ transform: activeTransform }}
      >
        <span className={`relative w-full h-full block ${hovered ? '' : 'meridian-idle-3d'}`}>
          {/* Layer 1: Deep obsidian-teal chassis + 3D rim depth */}
          <span
            className="meridian-layer-back absolute inset-0 rounded-[22%] border border-teal-300/45 shadow-[0_8px_20px_-4px_rgba(6,182,212,0.42),inset_0_1px_1px_rgba(255,255,255,0.28)]"
            style={{
              background:
                'radial-gradient(circle at 38% 30%, #1B8094 0%, #0F4C5C 52%, #071925 100%)',
            }}
            aria-hidden="true"
          />

          {/* Layer 2: Fixed background meridian graticule */}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            className="meridian-layer-mid absolute inset-0 w-full h-full block pointer-events-none"
            aria-hidden="true"
          >
            <g className="meridian-spin-ccw" opacity="0.55">
              <circle
                cx="256"
                cy="256"
                r="196"
                fill="none"
                stroke="#6FD0DF"
                strokeWidth="10"
                strokeDasharray="26 24 8 24"
                strokeLinecap="round"
              />
            </g>
            <circle cx="256" cy="256" r="144" fill="none" stroke="#FFFFFF" strokeWidth="7" opacity="0.22" />
            <line x1="112" y1="256" x2="400" y2="256" stroke="#94D2BD" strokeWidth="7" opacity="0.28" />
          </svg>

          {/* Layer 3: Tilted 3D Outer Azimuth Orbital Gimbal */}
          <span
            className="meridian-gimbal-outer absolute inset-[6%] rounded-full border-[2px] border-cyan-300/80 shadow-[0_0_10px_rgba(111,208,223,0.6)] pointer-events-none"
            aria-hidden="true"
          >
            <span className="absolute -top-1 left-1/2 -translate-x-1/2 h-2 w-2 rounded-full bg-cyan-200 shadow-[0_0_8px_#67E8F9]" />
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-1.5 w-1.5 rounded-full bg-emerald-300" />
          </span>

          {/* Layer 4: Orthogonal 3D Inner Meridian Armillary Ring */}
          <span
            className="meridian-gimbal-inner absolute inset-[16%] rounded-full border-[2px] border-white/80 shadow-[0_0_8px_rgba(255,255,255,0.45)] pointer-events-none"
            aria-hidden="true"
          />

          {/* Layer 5: Elevated Dual-Tone Compass Needle + Glowing Beacon Core */}
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            className="absolute inset-0 w-full h-full block pointer-events-none drop-shadow-[0_4px_6px_rgba(4,12,24,0.85)]"
            style={{ transform: 'translateZ(15px)' }}
            aria-hidden="true"
          >
            <g className="meridian-needle">
              <polygon points="256,96 298,256 256,288 214,256" fill="#FFFFFF" />
              <polygon points="256,416 298,256 256,288 214,256" fill="#5EEAD4" />
              <circle cx="256" cy="256" r="24" fill="#071925" stroke="#FFFFFF" strokeWidth="8" />
              <circle cx="256" cy="256" r="10" fill="#67E8F9" className="meridian-core-pulse" />
            </g>
          </svg>

          {/* Layer 6: Dynamic Cursor-Tracked Specular Glass Sheen */}
          <span
            className="absolute inset-0 rounded-[22%] pointer-events-none transition-opacity duration-200"
            style={{
              transform: 'translateZ(20px)',
              opacity: hovered ? 0.65 : 0.25,
              background: `radial-gradient(circle at ${tilt.glowX}% ${tilt.glowY}%, rgba(255,255,255,0.68) 0%, rgba(111,208,223,0.18) 32%, transparent 68%)`,
            }}
            aria-hidden="true"
          />
        </span>
      </span>
    </span>
  );
}
