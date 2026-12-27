interface MeridianLogoProps {
  className?: string;
  label?: string;
}

export function MeridianLogo({
  className = 'h-7 w-7',
  label = 'Meridian Desk mark',
}: MeridianLogoProps) {
  return (
    <span
      role="img"
      aria-label={label}
      data-testid="meridian-logo"
      className={`relative inline-flex items-center justify-center rounded-md overflow-hidden shrink-0 border border-teal-300/25 bg-[#0B1628] shadow-xs ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="meridianBgGlow" cx="50%" cy="42%" r="65%">
            <stop offset="0%" stopColor="#16697A" />
            <stop offset="65%" stopColor="#0F4C5C" />
            <stop offset="100%" stopColor="#091E2C" />
          </radialGradient>
        </defs>

        {/* Grounded Emblem Backdrop */}
        <rect width="512" height="512" rx="104" fill="url(#meridianBgGlow)" />

        {/* Outer Orbital Azimuth Ring (Counter-Clockwise) */}
        <g className="meridian-spin-ccw">
          <circle
            cx="256"
            cy="256"
            r="186"
            fill="none"
            stroke="#6FD0DF"
            strokeWidth="12"
            strokeDasharray="36 28 10 28"
            strokeLinecap="round"
            opacity="0.72"
          />
          <circle cx="256" cy="70" r="14" fill="#6FD0DF" />
          <circle cx="256" cy="442" r="9" fill="#94D2BD" opacity="0.85" />
        </g>

        {/* Gyroscopic Meridian Globe (Clockwise) */}
        <g className="meridian-spin-cw">
          <circle
            cx="256"
            cy="256"
            r="138"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="16"
            opacity="0.92"
          />
          <ellipse
            cx="256"
            cy="256"
            rx="62"
            ry="138"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="12"
            opacity="0.7"
          />
          <ellipse
            cx="256"
            cy="256"
            rx="138"
            ry="50"
            fill="none"
            stroke="#94D2BD"
            strokeWidth="10"
            opacity="0.58"
          />
          <line
            x1="118"
            y1="256"
            x2="394"
            y2="256"
            stroke="#FFFFFF"
            strokeWidth="12"
            opacity="0.7"
          />
        </g>

        {/* Signature Dual-Tone Compass Needle (Continuous Sweep) */}
        <g className="meridian-needle">
          <polygon points="256,124 290,256 256,284 222,256" fill="#FFFFFF" />
          <polygon points="256,388 290,256 256,284 222,256" fill="#6FD0DF" />
          <circle cx="256" cy="256" r="18" fill="#0B1628" stroke="#FFFFFF" strokeWidth="6" />
          <circle cx="256" cy="256" r="7" fill="#6FD0DF" className="meridian-core-pulse" />
        </g>
      </svg>
    </span>
  );
}
