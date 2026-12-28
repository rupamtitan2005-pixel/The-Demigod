import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Clock,
  Compass,
  Globe2,
  Loader2,
  MapPin,
  Maximize2,
  Newspaper,
  Radar,
  RotateCcw,
  Send,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { formatIstClock, formatIstDate } from '../utils/time';
import { generateObservatoryBriefAi, type ObservatoryBriefResponse } from '../utils/ai';
import type { NavSection } from '../types/intel';

export const IST_REFERENCE_LNG = 82.5;

export interface MeridianBearing {
  istLabel: string;
  istDateLabel: string;
  solarLng: number;
  solarLngLabel: string;
  antipodalLngLabel: string;
  solarMarkerDeg: number;
  solarDeclinationDeg: number;
  equationOfTimeMin: number;
  julianDate: number;
  modifiedJulianDate: number;
  istSiderealLabel: string;
  dayOfYear: number;
  daysInYear: number;
  weekOfYear: number;
  solarHemisphere: 'Northern' | 'Southern' | 'Equatorial';
  seasonPhase: string;
}

const COMPASS_SECTORS = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
] as const;

export function cardinalFromAzimuth(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_SECTORS[Math.round(norm / 22.5) % 16];
}

export function formatLongitudeLabel(lng: number): string {
  let norm = lng;
  while (norm > 180) norm -= 360;
  while (norm <= -180) norm += 360;
  const abs = Math.abs(norm);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  const hemi = norm === 0 ? '' : norm > 0 ? 'E' : 'W';
  return `${String(d).padStart(3, '0')}°${String(m).padStart(2, '0')}′${hemi || 'E'}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function resolveSeasonPhase(dayOfYear: number): string {
  if (dayOfYear >= 345 || dayOfYear <= 20) return 'Dec Solstice Window';
  if (dayOfYear >= 70 && dayOfYear <= 90) return 'Mar Equinox Window';
  if (dayOfYear >= 162 && dayOfYear <= 182) return 'Jun Solstice Window';
  if (dayOfYear >= 255 && dayOfYear <= 275) return 'Sep Equinox Window';
  if (dayOfYear > 20 && dayOfYear < 70) return 'Late Winter / Pre-Equinox';
  if (dayOfYear > 90 && dayOfYear < 162) return 'Boreal Spring / Pre-Solstice';
  if (dayOfYear > 182 && dayOfYear < 255) return 'Boreal Summer / Post-Solstice';
  return 'Boreal Autumn / Pre-Solstice';
}

export function computeSolarMeridian(date: Date): MeridianBearing {
  const hoursDecimal = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  let solarLng = (12 - hoursDecimal) * 15;
  if (solarLng > 180) solarLng -= 360;
  if (solarLng <= -180) solarLng += 360;

  let antipodal = solarLng + 180;
  if (antipodal > 180) antipodal -= 360;

  const solarLngLabel = formatLongitudeLabel(solarLng);
  const antipodalLngLabel = formatLongitudeLabel(antipodal);
  const istLabel = formatIstClock(date, true);
  const istDateLabel = formatIstDate(date);
  const istHoursDecimal = (hoursDecimal + 5.5) % 24;
  const solarMarkerDeg = Number((((istHoursDecimal / 24) * 360) % 360).toFixed(2));

  // Real Julian Date, Modified Julian Date & IST Local Sidereal Time (82.5°E)
  const julianDate = date.getTime() / 86400000 + 2440587.5;
  const modifiedJulianDate = julianDate - 2400000.5;
  const dSinceJ2000 = julianDate - 2451545.0;
  let lstHours = (18.697374558 + 24.06570982441908 * dSinceJ2000 + IST_REFERENCE_LNG / 15) % 24;
  if (lstHours < 0) lstHours += 24;
  const lH = Math.floor(lstHours);
  const lM = Math.floor((lstHours - lH) * 60);
  const lS = Math.floor(((lstHours - lH) * 60 - lM) * 60);
  const istSiderealLabel = `${String(lH).padStart(2, '0')}h ${String(lM).padStart(2, '0')}m ${String(lS).padStart(2, '0')}s`;

  // IST calendar day of year, week of year, declination & Equation of Time
  const istShifted = new Date(date.getTime() + 5.5 * 3600000);
  const year = istShifted.getUTCFullYear();
  const startOfYear = Date.UTC(year, 0, 0);
  const dayOfYear = Math.max(1, Math.floor((istShifted.getTime() - startOfYear) / 86400000));
  const daysInYear = isLeapYear(year) ? 366 : 365;
  const weekOfYear = Math.max(1, Math.ceil(dayOfYear / 7));

  const solarDeclinationDeg = Number(
    (23.44 * Math.sin(((2 * Math.PI) / daysInYear) * (dayOfYear - 81))).toFixed(2)
  );
  const bRad = ((2 * Math.PI) / daysInYear) * (dayOfYear - 81);
  const equationOfTimeMin = Number(
    (9.87 * Math.sin(2 * bRad) - 7.53 * Math.cos(bRad) - 1.5 * Math.sin(bRad)).toFixed(2)
  );

  const solarHemisphere =
    Math.abs(solarDeclinationDeg) < 0.5
      ? 'Equatorial'
      : solarDeclinationDeg > 0
      ? 'Northern'
      : 'Southern';

  return {
    istLabel,
    istDateLabel,
    solarLng,
    solarLngLabel,
    antipodalLngLabel,
    solarMarkerDeg,
    solarDeclinationDeg,
    equationOfTimeMin,
    julianDate,
    modifiedJulianDate,
    istSiderealLabel,
    dayOfYear,
    daysInYear,
    weekOfYear,
    solarHemisphere,
    seasonPhase: resolveSeasonPhase(dayOfYear),
  };
}

export function computeLongitudeTelemetry(lng: number, date: Date, solarLng: number) {
  const istHours = (date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600 + 5.5) % 24;
  const offsetFromIstHours = (lng - IST_REFERENCE_LNG) / 15;
  let localSolarHours = (istHours + offsetFromIstHours) % 24;
  if (localSolarHours < 0) localSolarHours += 24;
  const lh = Math.floor(localSolarHours);
  const lm = Math.floor((localSolarHours - lh) * 60);
  const localSolarLabel = `${String(lh).padStart(2, '0')}:${String(lm).padStart(2, '0')}`;

  let solarNoonIst = (12 - offsetFromIstHours) % 24;
  if (solarNoonIst < 0) solarNoonIst += 24;
  const nh = Math.floor(solarNoonIst);
  const nm = Math.floor((solarNoonIst - nh) * 60);
  const solarNoonIstLabel = `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')} IST`;

  const absOffset = Math.abs(offsetFromIstHours);
  const oh = Math.floor(absOffset);
  const om = Math.round((absOffset - oh) * 60);
  const sign = offsetFromIstHours === 0 ? '±' : offsetFromIstHours > 0 ? '+' : '-';
  const istOffsetLabel =
    oh === 0 && om === 0
      ? 'IST ±00:00'
      : `IST ${sign}${String(oh).padStart(2, '0')}:${String(om).padStart(2, '0')}`;

  let antipodal = lng + 180;
  if (antipodal > 180) antipodal -= 360;

  let delta = Math.abs(lng - solarLng);
  if (delta > 180) delta = 360 - delta;
  const eqKm = Math.round(delta * 111.32);

  return {
    lngLabel: formatLongitudeLabel(lng),
    antipodalLabel: formatLongitudeLabel(antipodal),
    localSolarLabel,
    solarNoonIstLabel,
    istOffsetLabel,
    deltaSolarDeg: delta.toFixed(1),
    equatorialKm: eqKm.toLocaleString('en-US'),
    daylightHint: delta < 90 ? 'Daylit Sector' : 'Night Sector',
  };
}

function formatZoneClock(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    return '--:--:--';
  }
}

function formatOffsetVsIst(date: Date, timeZone: string): string {
  try {
    const asZone = new Date(date.toLocaleString('en-US', { timeZone }));
    const asIst = new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    const diffMin = Math.round((asZone.getTime() - asIst.getTime()) / 60000);
    if (diffMin === 0) return 'IST';
    const sign = diffMin > 0 ? '+' : '-';
    const abs = Math.abs(diffMin);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `IST${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  } catch {
    return 'IST';
  }
}

const WORLD_CLOCK_ZONES = [
  { city: 'New Delhi', zone: 'Asia/Kolkata' },
  { city: 'Dubai', zone: 'Asia/Dubai' },
  { city: 'Singapore', zone: 'Asia/Singapore' },
  { city: 'Tokyo', zone: 'Asia/Tokyo' },
  { city: 'London', zone: 'Europe/London' },
  { city: 'New York', zone: 'America/New_York' },
] as const;

export interface ExternalPoseCommand {
  rx: number;
  ry: number;
  key: number;
}

interface MeridianLogoProps {
  className?: string;
  label?: string;
  interactive?: boolean;
  showTooltip?: boolean;
  depthScale?: number;
  onOrientationChange?: (rx: number, ry: number) => void;
  onOpenObservatory?: () => void;
  externalResetKey?: number;
  externalSpinKey?: number;
  externalPose?: ExternalPoseCommand | null;
}

interface TiltState {
  rx: number;
  ry: number;
  glowX: number;
  glowY: number;
}

const DEFAULT_TILT: TiltState = { rx: 0, ry: 0, glowX: 38, glowY: 28 };

// True spherical latitude-contoured housing slices (so side views look round, NEVER flat!)
const SPHERE_SLICE_PARAMS = [-0.82, -0.68, -0.52, -0.34, -0.17, 0, 0.17, 0.34, 0.52, 0.68, 0.82];
// Intersecting spherical great-circle meridian ribs for true 360° circular volume
const MERIDIAN_RIB_ANGLES = [0, 30, 60, 90, 120, 150];

export function MeridianLogo({
  className = 'h-16 w-16',
  label = 'Meridian Desk 3D Prime Meridian Sphere',
  interactive = true,
  showTooltip = false,
  depthScale = 1,
  onOrientationChange,
  onOpenObservatory,
  externalResetKey = 0,
  externalSpinKey = 0,
  externalPose = null,
}: MeridianLogoProps) {
  const uid = useId().replace(/:/g, '');
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    baseRx: number;
    baseRy: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    baseRx: 0,
    baseRy: 0,
  });

  const [now, setNow] = useState<Date>(() => new Date());
  const [hovered, setHovered] = useState(false);
  const [pinnedInfo, setPinnedInfo] = useState(false);
  const [lockedOrbit, setLockedOrbit] = useState(false);
  const [tilt, setTilt] = useState<TiltState>(DEFAULT_TILT);
  const [spinOffset, setSpinOffset] = useState(0);
  const [sphereRadiusPx, setSphereRadiusPx] = useState(32);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number }>({
    top: 80,
    left: 16,
    width: 240,
  });

  const infoVisible = showTooltip && (pinnedInfo || (hovered && !dragRef.current.active));

  const onOrientationChangeRef = useRef(onOrientationChange);
  useEffect(() => {
    onOrientationChangeRef.current = onOrientationChange;
  }, [onOrientationChange]);

  // Measure actual rendered element size so spherical Z depth matches true 3D circle radius!
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      // Sphere body occupies 76% of the element (inset-[12%]), so radius = 0.38 * width
      const nextR = Math.max(12, Math.round(Math.min(rect.width, rect.height) * 0.38));
      setSphereRadiusPx((prev) => (Math.abs(prev - nextR) <= 1 ? prev : nextR));
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const recomputePanelPosition = useCallback(() => {
    const el = rootRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(264, vw - 24);
    const estHeight = 225;

    let left = rect.left;
    if (left + width > vw - 12) {
      left = Math.max(12, vw - width - 12);
    }
    if (left < 12) left = 12;

    let top = rect.bottom + 10;
    if (top + estHeight > vh - 12) {
      top = Math.max(12, rect.top - estHeight - 10);
    }

    setPanelPos((prev) =>
      prev.top === top && prev.left === left && prev.width === width
        ? prev
        : { top, left, width }
    );
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!infoVisible) return;
    recomputePanelPosition();
    const onScrollOrResize = () => recomputePanelPosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [infoVisible, recomputePanelPosition]);

  useEffect(() => {
    if (!pinnedInfo) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      setPinnedInfo(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinnedInfo(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [pinnedInfo]);

  useEffect(() => {
    if (externalResetKey > 0) {
      setLockedOrbit(false);
      setTilt(DEFAULT_TILT);
      setSpinOffset(0);
      onOrientationChangeRef.current?.(0, 0);
    }
  }, [externalResetKey]);

  useEffect(() => {
    if (externalSpinKey > 0) {
      setSpinOffset((prev) => prev + 360);
    }
  }, [externalSpinKey]);

  const poseKey = externalPose?.key ?? 0;
  const poseRx = externalPose?.rx ?? 0;
  const poseRy = externalPose?.ry ?? 0;

  useEffect(() => {
    if (poseKey === 0) return;
    setLockedOrbit(true);
    setSpinOffset(0);
    setTilt({
      rx: poseRx,
      ry: poseRy,
      glowX: Math.max(10, Math.min(90, 50 + (poseRy % 90) * 0.45)),
      glowY: Math.max(10, Math.min(90, 50 - poseRx * 0.45)),
    });
    onOrientationChangeRef.current?.(poseRx, poseRy);
  }, [poseKey, poseRx, poseRy]);

  const bearing = useMemo(() => computeSolarMeridian(now), [now]);

  const ticks = useMemo(() => {
    return Array.from({ length: 36 }, (_, i) => {
      const deg = i * 10;
      const rad = ((deg - 90) * Math.PI) / 180;
      const isCardinal = deg % 90 === 0;
      const isMajor = deg % 30 === 0;
      const rOuter = 216;
      const rInner = isCardinal ? 174 : isMajor ? 186 : 198;
      return {
        deg,
        isCardinal,
        isMajor,
        x1: 256 + Math.cos(rad) * rInner,
        y1: 256 + Math.sin(rad) * rInner,
        x2: 256 + Math.cos(rad) * rOuter,
        y2: 256 + Math.sin(rad) * rOuter,
      };
    });
  }, []);

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = rootRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1));
      const rx = -ny * 34;
      const ry = nx * 42;
      setTilt({
        rx,
        ry,
        glowX: 50 + nx * 38,
        glowY: 50 + ny * 38,
      });
      onOrientationChangeRef.current?.(rx, ry);
    },
    []
  );

  const handlePointerEnter = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    setHovered(true);
    if (!lockedOrbit) {
      updateFromPointer(e.clientX, e.clientY);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      baseRx: tilt.rx,
      baseRy: tilt.ry,
    };
    setHovered(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
        setLockedOrbit(true);
      }
      const rx = Math.max(-85, Math.min(85, dragRef.current.baseRx - dy * 0.8));
      const ry = dragRef.current.baseRy + dx * 0.9;
      setTilt({
        rx,
        ry,
        glowX: Math.max(10, Math.min(90, 50 + (ry % 90) * 0.45)),
        glowY: Math.max(10, Math.min(90, 50 - rx * 0.45)),
      });
      onOrientationChangeRef.current?.(rx, ry);
      return;
    }
    if (!lockedOrbit) {
      updateFromPointer(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!interactive) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (!wasMoved) {
      setSpinOffset((prev) => prev + 360);
      if (showTooltip) {
        setPinnedInfo((prev) => !prev);
      }
    }
  };

  const handlePointerLeave = () => {
    if (!interactive) return;
    dragRef.current.active = false;
    setHovered(false);
    if (!lockedOrbit) {
      setTilt(DEFAULT_TILT);
      onOrientationChangeRef.current?.(0, 0);
    }
  };

  const handleDoubleClick = () => {
    if (!interactive) return;
    setLockedOrbit(false);
    setTilt(DEFAULT_TILT);
    setSpinOffset(0);
    onOrientationChangeRef.current?.(0, 0);
  };

  const stageTransform =
    hovered || lockedOrbit || spinOffset !== 0
      ? `rotateX(${tilt.rx.toFixed(1)}deg) rotateY(${(tilt.ry + spinOffset).toFixed(1)}deg) scale3d(${hovered ? 1.04 : 1}, ${hovered ? 1.04 : 1}, ${hovered ? 1.04 : 1})`
      : 'rotateX(0deg) rotateY(0deg)';

  // True spherical depth proportioned to the rendered circle radius (not a flat coin!)
  const sphereHalfDepth = sphereRadiusPx * Math.min(1, Math.max(0.72, 0.78 + (depthScale - 1) * 0.1));
  const zDial = sphereHalfDepth * 0.56;
  const zGlobe = sphereHalfDepth * 0.74;
  const zNeedle = sphereHalfDepth * 0.92;
  const zGlass = sphereHalfDepth * 1.02;

  const frontGradNorth = `m3d-fn-${uid}`;
  const frontGradSouth = `m3d-fs-${uid}`;
  const backGradNorth = `m3d-bn-${uid}`;
  const backGradSouth = `m3d-bs-${uid}`;

  const renderCompassFace = (side: 'front' | 'back') => {
    const isBack = side === 'back';
    const baseTransform = isBack ? 'rotateY(180deg)' : '';
    const gradN = isBack ? backGradNorth : frontGradNorth;
    const gradS = isBack ? backGradSouth : frontGradSouth;
    const solarAngle = isBack ? -bearing.solarMarkerDeg : bearing.solarMarkerDeg;
    const rightLabel = isBack ? 'W' : 'E';
    const leftLabel = isBack ? 'E' : 'W';

    return (
      <>
        {/* Face Dial seated inside spherical contour */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 512 512"
          className="absolute inset-[18%] w-[64%] h-[64%] block pointer-events-none"
          style={{
            transform: `${baseTransform} translateZ(${zDial.toFixed(1)}px)`,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
          aria-hidden="true"
        >
          <circle
            cx="256"
            cy="256"
            r="228"
            fill={isBack ? '#0C1726' : '#091220'}
            stroke={isBack ? '#476282' : '#334866'}
            strokeWidth="8"
          />
          <circle
            cx="256"
            cy="256"
            r="214"
            fill="none"
            stroke={isBack ? '#243A57' : '#1E3048'}
            strokeWidth="3"
          />
          <circle
            cx="256"
            cy="256"
            r="172"
            fill="none"
            stroke={isBack ? '#294462' : '#1E3048'}
            strokeWidth="4"
            strokeDasharray={isBack ? '8 6' : undefined}
          />
          {ticks.map((t) => (
            <line
              key={t.deg}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.isCardinal ? '#E2E8F0' : t.isMajor ? '#7C93B0' : '#334155'}
              strokeWidth={t.isCardinal ? 10 : t.isMajor ? 6 : 4}
            />
          ))}
          <text x="256" y="84" textAnchor="middle" fill="#F1F5F9" fontSize="30" fontFamily="monospace" fontWeight="700">
            N
          </text>
          <text x="256" y="452" textAnchor="middle" fill="#94A3B8" fontSize="24" fontFamily="monospace" fontWeight="600">
            S
          </text>
          <text x="438" y="265" textAnchor="middle" fill="#94A3B8" fontSize="24" fontFamily="monospace" fontWeight="600">
            {rightLabel}
          </text>
          <text x="74" y="265" textAnchor="middle" fill="#94A3B8" fontSize="24" fontFamily="monospace" fontWeight="600">
            {leftLabel}
          </text>
          {isBack && (
            <>
              <text x="256" y="156" textAnchor="middle" fill="#5EEAD4" fontSize="16" fontFamily="monospace" letterSpacing="2">
                82°30′E · IST
              </text>
              <text x="256" y="374" textAnchor="middle" fill="#94A3B8" fontSize="15" fontFamily="monospace" letterSpacing="1.5">
                {bearing.istLabel}
              </text>
            </>
          )}
        </svg>

        {/* Floating Graticule + Live Sub-Solar Meridian Pointer */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 512 512"
          className="absolute inset-[18%] w-[64%] h-[64%] block pointer-events-none"
          style={{
            transform: `${baseTransform} translateZ(${zGlobe.toFixed(1)}px)`,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
          aria-hidden="true"
        >
          <g fill="none" stroke={isBack ? '#4DB6C6' : '#3C99AA'} strokeOpacity="0.52" strokeWidth="5">
            <circle cx="256" cy="256" r="134" stroke="#64748B" strokeOpacity="0.58" strokeWidth="6" />
            <line x1="122" y1="256" x2="390" y2="256" strokeOpacity="0.45" />
            <path d="M140,192 Q256,216 372,192" strokeOpacity="0.32" />
            <path d="M140,320 Q256,296 372,320" strokeOpacity="0.32" />
            <line x1="256" y1="122" x2="256" y2="390" stroke="#94A3B8" strokeOpacity="0.5" />
            <ellipse cx="256" cy="256" rx="64" ry="134" />
            <ellipse cx="256" cy="256" rx="108" ry="134" strokeOpacity="0.26" />
          </g>
          <g
            style={{
              transformOrigin: '256px 256px',
              transform: `rotate(${solarAngle}deg)`,
              transition: 'transform 400ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <polygon points="256,28 272,60 240,60" fill="#5EEAD4" stroke="#0B1220" strokeWidth="3" />
          </g>
        </svg>

        {/* Dual-Metal Machined Compass Needle */}
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 512 512"
          className="absolute inset-[18%] w-[64%] h-[64%] block pointer-events-none drop-shadow-[0_6px_8px_rgba(2,6,23,0.72)]"
          style={{
            transform: `${baseTransform} translateZ(${zNeedle.toFixed(1)}px)`,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradN} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#CBD5E1" />
            </linearGradient>
            <linearGradient id={gradS} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B9AA9" />
              <stop offset="100%" stopColor="#0F4C5C" />
            </linearGradient>
          </defs>
          <g className={hovered || lockedOrbit ? '' : 'meridian-needle-float'}>
            <polygon points="256,96 298,256 256,256" fill={`url(#${gradN})`} />
            <polygon points="256,96 214,256 256,256" fill="#DDE4EC" />
            <polygon points="256,416 298,256 256,256" fill={`url(#${gradS})`} />
            <polygon points="256,416 214,256 256,256" fill="#175D6E" />
            <line x1="256" y1="96" x2="256" y2="416" stroke="#091220" strokeOpacity="0.38" strokeWidth="3" />
            <circle cx="256" cy="256" r="26" fill="#0B1220" stroke="#E2E8F0" strokeWidth="8" />
            <circle cx="256" cy="256" r="9" fill="#5EEAD4" />
          </g>
        </svg>

        {/* Convex Optical Glass Highlight */}
        <span
          aria-hidden="true"
          className="absolute inset-[18%] rounded-full pointer-events-none transition-opacity duration-200"
          style={{
            transform: `${baseTransform} translateZ(${zGlass.toFixed(1)}px)`,
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
            opacity: hovered ? 0.48 : 0.24,
            background: `radial-gradient(circle at ${tilt.glowX}% ${tilt.glowY}%, rgba(255,255,255,0.48) 0%, rgba(148,163,184,0.12) 38%, transparent 72%)`,
          }}
        />
      </>
    );
  };

  const infoPanel =
    infoVisible && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={panelRef}
            role={pinnedInfo ? 'dialog' : 'tooltip'}
            aria-label="Meridian Instrument Info Panel"
            style={{
              position: 'fixed',
              top: panelPos.top,
              left: panelPos.left,
              width: panelPos.width,
              zIndex: 80,
            }}
            className="rounded-xl bg-[#0B1220]/98 backdrop-blur-md border border-[#2B3B52] shadow-2xl px-3.5 py-2.5 text-left text-[10.5px] font-mono leading-relaxed text-slate-300"
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#1E293B]">
              <span className="text-[9.5px] uppercase tracking-wider text-teal-300 font-semibold">
                {pinnedInfo ? 'Meridian Telemetry (Pinned)' : '3D Meridian Sphere'}
              </span>
              {pinnedInfo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinnedInfo(false);
                  }}
                  aria-label="Close meridian info panel"
                  className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="space-y-1 pt-1.5">
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">Sub-Solar</span>
                <span className="text-teal-300 font-semibold">{bearing.solarLngLabel}</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">Antipodal</span>
                <span className="text-slate-200">{bearing.antipodalLngLabel}</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">IST Date</span>
                <span className="text-slate-100">{bearing.istDateLabel}</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">IST Time</span>
                <span className="text-slate-100 font-semibold">{bearing.istLabel}</span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">Declination</span>
                <span className="text-slate-200">
                  {bearing.solarDeclinationDeg >= 0 ? '+' : ''}
                  {bearing.solarDeclinationDeg}° ({bearing.solarHemisphere[0]})
                </span>
              </div>
              <div className="flex items-center justify-between tabular-nums">
                <span className="text-slate-400">Day / Week</span>
                <span className="text-slate-200">
                  D{bearing.dayOfYear}/{bearing.daysInYear} · W{bearing.weekOfYear}
                </span>
              </div>
            </div>

            {onOpenObservatory && pinnedInfo && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPinnedInfo(false);
                  onOpenObservatory();
                }}
                className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white font-sans text-[11px] font-medium transition-colors"
              >
                <Maximize2 className="h-3 w-3" />
                Open 3D Observatory
              </button>
            )}

            <p className="text-[9px] text-slate-500 mt-2 pt-1.5 border-t border-[#1E293B]">
              {pinnedInfo
                ? 'Tap logo again or × to close · Drag 360° to orbit'
                : 'Tap to pin info · Drag 360° · Double-click reset'}
            </p>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <span
        ref={rootRef}
        role="img"
        aria-label={`${label} · Sub-solar meridian ${bearing.solarLngLabel} · ${bearing.istLabel}`}
        title="Meridian Desk 3D Sphere · Click to pin info · Drag 360° to inspect all sides · Double-click reset"
        data-testid="meridian-logo"
        onPointerEnter={handlePointerEnter}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        className={`meridian-scene-3d meridian-instrument relative inline-flex items-center justify-center shrink-0 select-none touch-none ${
          hovered || lockedOrbit || pinnedInfo ? 'meridian-is-active' : ''
        } ${interactive ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
      >
        <span
          className={`meridian-stage-3d relative w-full h-full block transition-transform ${
            dragRef.current.active
              ? 'duration-0'
              : hovered
              ? 'duration-150 ease-out'
              : 'duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]'
          }`}
          style={{ transform: stageTransform }}
        >
          <span
            className={`relative w-full h-full block ${hovered || lockedOrbit ? '' : 'meridian-idle-precess'}`}
            style={{ transformStyle: 'preserve-3d' }}
          >
            {/* Contoured 11-Slice Spherical Core — rounded profile from EVERY angle (never flat!) */}
            {SPHERE_SLICE_PARAMS.map((t) => {
              const z = t * sphereHalfDepth * 0.62;
              const ringScale = Math.sqrt(Math.max(0.18, 1 - t * t));
              const isEquator = t === 0;
              return (
                <span
                  key={t}
                  aria-hidden="true"
                  className="absolute inset-[13%] rounded-full pointer-events-none"
                  style={{
                    transform: `translateZ(${z.toFixed(1)}px) scale(${ringScale.toFixed(3)})`,
                    background: isEquator
                      ? 'radial-gradient(circle at 35% 30%, #2B4261 0%, #101E33 58%, #070E1B 100%)'
                      : 'radial-gradient(circle at 35% 30%, #1F324D 0%, #0D192B 62%, #060D19 100%)',
                    border: isEquator
                      ? '1.5px solid rgba(94, 234, 212, 0.55)'
                      : '1px solid rgba(100, 116, 139, 0.35)',
                  }}
                />
              );
            })}

            {/* True 3D Intersecting Great-Circle Meridian Sphere Ribs (visible as a FULL CIRCLE from ±90° sides!) */}
            {MERIDIAN_RIB_ANGLES.map((deg) => (
              <span
                key={`mer-${deg}`}
                aria-hidden="true"
                className={`absolute inset-[12%] rounded-full pointer-events-none ${
                  deg === 0 || deg === 90
                    ? 'border-[1.8px] border-teal-300/65'
                    : 'border-[1.2px] border-slate-300/40'
                }`}
                style={{ transform: `rotateY(${deg}deg)` }}
              />
            ))}

            {/* Equatorial & Tropic Latitude Great-Circle Rings (visible as a FULL CIRCLE from top/bottom!) */}
            <span
              aria-hidden="true"
              className="absolute inset-[12%] rounded-full border-[1.8px] border-teal-400/65 pointer-events-none"
              style={{ transform: 'rotateX(90deg)' }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-[12%] rounded-full border-[1.2px] border-slate-300/40 pointer-events-none"
              style={{ transform: 'rotateX(45deg)' }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-[12%] rounded-full border-[1.2px] border-slate-300/40 pointer-events-none"
              style={{ transform: 'rotateX(-45deg)' }}
            />

            {/* Outer Orbiting 3D Azimuth Armillary Ring */}
            <span
              aria-hidden="true"
              className="meridian-ring-outer-3d absolute inset-[-1%] rounded-full border-[2.5px] border-slate-300/75 pointer-events-none"
              style={{
                boxShadow: 'inset 0 0 0 1px rgba(15, 76, 92, 0.45)',
              }}
            >
              <span className="absolute -top-[3px] left-1/2 -translate-x-1/2 h-[6px] w-[6px] rounded-full bg-slate-200 border border-slate-700" />
              <span className="absolute -bottom-[3px] left-1/2 -translate-x-1/2 h-[6px] w-[6px] rounded-full bg-teal-400 border border-slate-900" />
            </span>

            {/* Orthogonal Inner 3D Meridian Armillary Ring */}
            <span
              aria-hidden="true"
              className="meridian-ring-inner-3d absolute inset-[5%] rounded-full border-[2px] border-teal-400/70 pointer-events-none"
            />

            {/* Front & Rear Compass Faces */}
            {renderCompassFace('front')}
            {renderCompassFace('back')}
          </span>
        </span>
      </span>
      {infoPanel}
    </>
  );
}

/** Interactive Full-Size 3D Meridian Observatory Modal (All Detailed Telemetry + Live Gemini AI Analyst) */
export function MeridianObservatoryModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate?: (section: NavSection) => void;
}) {
  const [angles, setAngles] = useState({ rx: 0, ry: 0 });
  const [resetKey, setResetKey] = useState(0);
  const [spinKey, setSpinKey] = useState(0);
  const [pose, setPose] = useState<ExternalPoseCommand | null>(null);
  const [inspectLng, setInspectLng] = useState<number>(82.5);
  const [now, setNow] = useState<Date>(() => new Date());

  // AI Observatory Analyst state
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiBrief, setAiBrief] = useState<ObservatoryBriefResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNow(new Date()), 1000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const handleOrientationChange = useCallback((rx: number, ry: number) => {
    setAngles((prev) => (prev.rx === rx && prev.ry === ry ? prev : { rx, ry }));
  }, []);

  if (!open) return null;

  const bearing = computeSolarMeridian(now);
  const inspected = computeLongitudeTelemetry(inspectLng, now, bearing.solarLng);
  const normAz = ((Math.round(angles.ry) % 360) + 360) % 360;
  const azDisplay = normAz.toString().padStart(3, '0');
  const elDisplay = `${angles.rx >= 0 ? '+' : ''}${Math.round(angles.rx)}°`;
  const showingRear = normAz > 90 && normAz < 270;
  const sectorLabel = cardinalFromAzimuth(normAz);

  const jumpToPose = (rx: number, ry: number) => {
    setPose({ rx, ry, key: Date.now() });
  };

  const handleBackToMainMenu = () => {
    if (onNavigate) {
      onNavigate('overview');
    }
    onClose();
  };

  const runAiAnalysis = async (customQuestion?: string) => {
    const q = (customQuestion ?? aiQuestion).trim();
    setAiLoading(true);
    setAiError('');
    try {
      const resp = await generateObservatoryBriefAi({
        istDateLabel: bearing.istDateLabel,
        istLabel: bearing.istLabel,
        solarLngLabel: bearing.solarLngLabel,
        antipodalLngLabel: bearing.antipodalLngLabel,
        solarDeclinationDeg: bearing.solarDeclinationDeg,
        solarHemisphere: bearing.solarHemisphere,
        istSiderealLabel: bearing.istSiderealLabel,
        julianDate: bearing.julianDate,
        dayOfYear: bearing.dayOfYear,
        inspectLng,
        inspectLngLabel: inspected.lngLabel,
        localSolarLabel: inspected.localSolarLabel,
        solarNoonIstLabel: inspected.solarNoonIstLabel,
        istOffsetLabel: inspected.istOffsetLabel,
        deltaSolarDeg: inspected.deltaSolarDeg,
        daylightHint: inspected.daylightHint,
        activeFace: showingRear ? 'REAR' : 'FRONT',
        azimuthDeg: normAz,
        elevationDeg: Math.round(angles.rx),
        sectorLabel,
        question: q || undefined,
      });
      setAiBrief(resp);
      if (!customQuestion && q) {
        setAiQuestion('');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI observatory briefing.');
    } finally {
      setAiLoading(false);
    }
  };

  const quickNavItems: Array<{
    section: NavSection;
    label: string;
    code: string;
    icon: typeof Globe2;
  }> = [
    { section: 'overview', label: 'Main Menu', code: '01', icon: ArrowLeft },
    { section: 'maps', label: 'GEOINT Lab', code: '03', icon: Maximize2 },
    { section: 'countries', label: 'Country Intel', code: '04', icon: Globe2 },
    { section: 'news', label: 'Live News', code: '09', icon: Newspaper },
    { section: 'intels', label: 'Intels Hub', code: '11', icon: Radar },
    { section: 'directorate', label: 'AI Directorate', code: '12', icon: Sparkles },
  ];

  const aiQuickPrompts = [
    'Key chokepoints & corridors on this meridian',
    'How does the solar terminator affect satellite optics now?',
    'Night-side strategic hubs opposite this longitude',
    'Explain IST 82.5°E solar noon alignment today',
  ];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-2.5 sm:p-4 bg-[#020617]/82 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Interactive 3D Meridian Observatory"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] rounded-2xl bg-[#0B1220] border border-[#24344B] desk-graticule shadow-2xl overflow-hidden text-white flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <header className="shrink-0 px-4 sm:px-6 py-3 sm:py-3.5 border-b border-[#1E293B] bg-[#0B1220]/95 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackToMainMenu}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#2B3B52] bg-[#111B2E] hover:bg-[#192842] text-[11px] font-medium text-slate-100 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-teal-300" />
              <span className="hidden sm:inline">Main Menu</span>
              <span className="sm:hidden">Back</span>
            </button>
            <div className="min-w-0">
              <p className="font-mono text-[9.5px] sm:text-[10.5px] tracking-wide text-teal-300 truncate">
                Meridian Desk · Spherical Prime Meridian &amp; AI Analyst
              </p>
              <h2 className="font-display text-sm sm:text-lg font-bold tracking-tight text-white truncate">
                Interactive 3D Observatory
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Observatory"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.08] shrink-0 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain desk-scroll p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
            {/* Left Column: True Spherical 3D Instrument Stage & Controls */}
            <div className="lg:col-span-5 flex flex-col items-center gap-3.5">
              <div className="w-full rounded-xl bg-[#08101C]/85 border border-[#1E2E44] py-6 px-4 flex flex-col items-center justify-center overflow-hidden">
                <MeridianLogo
                  className="h-48 w-48 sm:h-56 sm:w-56"
                  depthScale={1.25}
                  interactive
                  onOrientationChange={handleOrientationChange}
                  externalResetKey={resetKey}
                  externalSpinKey={spinKey}
                  externalPose={pose}
                />
                <p className="mt-4 font-mono text-[10px] text-slate-400 text-center">
                  Drag 360° to inspect spherical frame, sides &amp; rear dial · Double-click reset
                </p>
              </div>

              <div className="w-full grid grid-cols-4 gap-1.5">
                {[
                  { label: 'Front', rx: 0, ry: 0 },
                  { label: 'Rear Dial', rx: 0, ry: 180 },
                  { label: 'Side', rx: 0, ry: 90 },
                  { label: 'Top Tilt', rx: 52, ry: 0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => jumpToPose(preset.rx, preset.ry)}
                    className="px-2 py-1.5 rounded-lg border border-[#24344B] bg-[#0E1828] hover:bg-[#172842] text-[10.5px] font-medium text-slate-200 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="w-full grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setResetKey((k) => k + 1)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#2B3B52] bg-[#111B2E] hover:bg-[#192842] text-xs font-medium text-slate-200 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-teal-300" />
                  Reset True North
                </button>
                <button
                  type="button"
                  onClick={() => setSpinKey((k) => k + 1)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-xs font-medium text-white transition-colors"
                >
                  <Compass className="h-3.5 w-3.5 text-teal-200" />
                  Calibrate Sweep
                </button>
              </div>

              {/* Orientation & Earth Constants Grid */}
              <div className="w-full grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-[#08101C] border border-[#1E2E44] px-3 py-2">
                  <p className="font-mono text-[9.5px] text-slate-400">Active Face</p>
                  <p className="font-mono text-xs font-semibold text-teal-300 mt-0.5">
                    {showingRear ? 'REAR DIAL' : 'FRONT DIAL'}
                  </p>
                </div>
                <div className="rounded-lg bg-[#08101C] border border-[#1E2E44] px-3 py-2">
                  <p className="font-mono text-[9.5px] text-slate-400">Bearing / Sector</p>
                  <p className="font-mono text-xs font-semibold text-white tabular-nums mt-0.5">
                    {azDisplay}° {sectorLabel}
                  </p>
                </div>
                <div className="rounded-lg bg-[#08101C] border border-[#1E2E44] px-3 py-2">
                  <p className="font-mono text-[9.5px] text-slate-400">Elevation</p>
                  <p className="font-mono text-xs font-semibold text-white tabular-nums mt-0.5">
                    {elDisplay}
                  </p>
                </div>
                <div className="rounded-lg bg-[#08101C] border border-[#1E2E44] px-3 py-2">
                  <p className="font-mono text-[9.5px] text-slate-400">Rotation Rate</p>
                  <p className="font-mono text-xs font-semibold text-slate-100 tabular-nums mt-0.5">
                    15.041° / hr
                  </p>
                </div>
              </div>

              <div className="w-full rounded-xl bg-[#08101C] border border-[#1E2E44] divide-y divide-[#1E2E44] text-[11px]">
                <div className="px-3.5 py-2 flex items-center justify-between">
                  <span className="text-slate-400">Axial Obliquity</span>
                  <span className="font-mono text-slate-100 tabular-nums">23.439°</span>
                </div>
                <div className="px-3.5 py-2 flex items-center justify-between">
                  <span className="text-slate-400">Mean Orbital Velocity</span>
                  <span className="font-mono text-slate-100 tabular-nums">107,226 km/h</span>
                </div>
                <div className="px-3.5 py-2 flex items-center justify-between">
                  <span className="text-slate-400">IST Reference Meridian</span>
                  <span className="font-mono text-teal-300 tabular-nums">082°30′E (Mirzapur)</span>
                </div>
                <div className="px-3.5 py-2 flex items-center justify-between">
                  <span className="text-slate-400">Season Phase</span>
                  <span className="font-mono text-slate-200 text-right">{bearing.seasonPhase}</span>
                </div>
              </div>
            </div>

            {/* Right Column: Detailed IST Telemetry, Inspector, World Clocks & AI */}
            <div className="lg:col-span-7 space-y-4">
              {/* Comprehensive Astronomical & Geodetic Telemetry */}
              <div className="rounded-xl bg-[#08101C] border border-[#1E2E44] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#1E2E44] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sun className="h-3.5 w-3.5 text-teal-300" />
                    <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-slate-200 font-semibold">
                      Full IST Geodetic &amp; Solar Ephemeris
                    </h3>
                  </div>
                  <span className="font-mono text-[9.5px] text-teal-300 tabular-nums">
                    D{bearing.dayOfYear}/{bearing.daysInYear} · W{bearing.weekOfYear}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-[#1E2E44] text-xs">
                  <div className="divide-y divide-[#1E2E44] sm:border-r border-[#1E2E44]">
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Current IST</span>
                      <span className="font-mono text-white tabular-nums font-semibold">
                        {bearing.istDateLabel} · {bearing.istLabel}
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Sub-Solar Meridian</span>
                      <span className="font-mono text-teal-300 tabular-nums font-semibold">
                        {bearing.solarLngLabel}
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Antipodal Meridian</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {bearing.antipodalLngLabel}
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Solar Declination</span>
                      <span className="font-mono text-slate-100 tabular-nums">
                        {bearing.solarDeclinationDeg >= 0 ? '+' : ''}
                        {bearing.solarDeclinationDeg}° · {bearing.solarHemisphere}
                      </span>
                    </div>
                  </div>
                  <div className="divide-y divide-[#1E2E44]">
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">IST Sidereal (82.5°E)</span>
                      <span className="font-mono text-slate-100 tabular-nums">
                        {bearing.istSiderealLabel}
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Equation of Time</span>
                      <span className="font-mono text-slate-100 tabular-nums">
                        {bearing.equationOfTimeMin >= 0 ? '+' : ''}
                        {bearing.equationOfTimeMin} min
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Julian Date (JD)</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {bearing.julianDate.toFixed(4)}
                      </span>
                    </div>
                    <div className="px-3.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-slate-400">Modified JD (MJD)</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {bearing.modifiedJulianDate.toFixed(4)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Interactive Longitude / Meridian Inspector */}
              <div className="rounded-xl bg-[#08101C] border border-[#1E2E44] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-teal-300" />
                    <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-slate-200 font-semibold">
                      Meridian Inspector
                    </h3>
                  </div>
                  <span className="font-mono text-[10px] text-teal-300 tabular-nums">
                    {inspected.lngLabel} · {inspected.daylightHint} · {inspected.equatorialKm} km to Sun
                  </span>
                </div>

                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={0.5}
                  value={inspectLng}
                  onChange={(e) => setInspectLng(Number(e.target.value))}
                  aria-label="Inspect longitude meridian"
                  className="w-full accent-[#2DD4BF] cursor-pointer"
                />

                <div className="flex flex-wrap gap-1">
                  {[
                    { label: 'IST 82.5°E', value: 82.5 },
                    { label: 'Prime 0°', value: 0 },
                    { label: 'Hormuz 56.3°E', value: 56.3 },
                    { label: 'Malacca 101°E', value: 101 },
                    { label: 'Tokyo 139.7°E', value: 139.7 },
                    { label: 'NYC 74°W', value: -74 },
                    { label: 'Sun Now', value: Number(bearing.solarLng.toFixed(1)) },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setInspectLng(p.value)}
                      className="px-2 py-0.5 rounded border border-[#24344B] bg-[#0E1828] hover:bg-[#172842] font-mono text-[9.5px] text-slate-300 transition-colors"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[10.5px]">
                  <div className="rounded bg-[#0D1626] border border-[#1A293F] px-2.5 py-1.5">
                    <span className="block font-mono text-[9px] text-slate-400">Local Solar</span>
                    <span className="font-mono text-white tabular-nums">{inspected.localSolarLabel}</span>
                  </div>
                  <div className="rounded bg-[#0D1626] border border-[#1A293F] px-2.5 py-1.5">
                    <span className="block font-mono text-[9px] text-slate-400">IST Offset</span>
                    <span className="font-mono text-teal-300 tabular-nums">{inspected.istOffsetLabel}</span>
                  </div>
                  <div className="rounded bg-[#0D1626] border border-[#1A293F] px-2.5 py-1.5">
                    <span className="block font-mono text-[9px] text-slate-400">Solar Noon</span>
                    <span className="font-mono text-slate-200 tabular-nums">{inspected.solarNoonIstLabel}</span>
                  </div>
                  <div className="rounded bg-[#0D1626] border border-[#1A293F] px-2.5 py-1.5">
                    <span className="block font-mono text-[9px] text-slate-400">Dist to Sun</span>
                    <span className="font-mono text-slate-200 tabular-nums">{inspected.deltaSolarDeg}°</span>
                  </div>
                </div>
              </div>

              {/* Synchronized World Desk Clocks (Relative to IST) */}
              <div className="rounded-xl bg-[#08101C] border border-[#1E2E44] overflow-hidden">
                <div className="px-3.5 py-2 border-b border-[#1E2E44] flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-teal-300" />
                  <h3 className="font-mono text-[10.5px] uppercase tracking-wider text-slate-200 font-semibold">
                    World Desk Clocks (IST Reference)
                  </h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 divide-x divide-y divide-[#1E2E44]">
                  {WORLD_CLOCK_ZONES.map((z) => (
                    <div key={z.city} className="px-3 py-2">
                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                        <span className="truncate">{z.city}</span>
                        <span className="font-mono text-[8.5px] text-slate-500">
                          {formatOffsetVsIst(now, z.zone)}
                        </span>
                      </div>
                      <p className="font-mono text-xs font-semibold text-white tabular-nums mt-0.5">
                        {formatZoneClock(now, z.zone)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Integrated AI Observatory Analyst */}
              <div className="rounded-xl bg-[#0A1525] border border-[#1E3B4D] p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-teal-300" />
                    <h3 className="font-mono text-[11px] uppercase tracking-wider text-teal-200 font-semibold">
                      AI Meridian &amp; Geodetic Analyst
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void runAiAnalysis()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] disabled:opacity-60 text-[11px] font-medium text-white transition-colors"
                  >
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    {aiLoading ? 'Analyzing...' : 'Analyze Meridian'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {aiQuickPrompts.map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      disabled={aiLoading}
                      onClick={() => {
                        setAiQuestion(promptText);
                        void runAiAnalysis(promptText);
                      }}
                      className="px-2 py-1 rounded-md border border-[#1F3A4D] bg-[#0B192B] hover:bg-[#132842] disabled:opacity-50 text-[10px] text-slate-300 transition-colors"
                    >
                      {promptText}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAiAnalysis();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    placeholder={`Ask AI about ${inspected.lngLabel}, solar terminator, or corridors...`}
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#07101C] border border-[#1E3449] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
                  />
                  <button
                    type="submit"
                    disabled={aiLoading}
                    aria-label="Send question to AI Observatory Analyst"
                    className="inline-flex items-center justify-center p-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] disabled:opacity-50 text-white shrink-0 transition-colors"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>

                {aiError && (
                  <p className="text-[11px] text-rose-300 bg-rose-950/50 border border-rose-800/50 rounded-lg px-3 py-2">
                    {aiError}
                  </p>
                )}

                {aiBrief && (
                  <div className="space-y-3 pt-2 border-t border-[#1A3042] text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="font-display text-sm font-bold text-white">
                        {aiBrief.headline}
                      </h4>
                      <span className="font-mono text-[9.5px] text-teal-300/90 tabular-nums">
                        {aiBrief.generatedAt}
                      </span>
                    </div>

                    {aiBrief.answer && (
                      <p className="text-teal-100 bg-[#0F4C5C]/25 border border-teal-500/30 rounded-lg px-3 py-2 leading-relaxed">
                        {aiBrief.answer}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11.5px] leading-relaxed">
                      <div className="rounded-lg bg-[#07101C] border border-[#1A2D42] p-2.5 space-y-1">
                        <span className="font-mono text-[9.5px] uppercase text-slate-400">Solar Zone</span>
                        <p className="text-slate-200">{aiBrief.solarZoneAssessment}</p>
                      </div>
                      <div className="rounded-lg bg-[#07101C] border border-[#1A2D42] p-2.5 space-y-1">
                        <span className="font-mono text-[9.5px] uppercase text-slate-400">Geodetic Summary</span>
                        <p className="text-slate-200">{aiBrief.geodeticSummary}</p>
                      </div>
                    </div>

                    {aiBrief.strategicCorridors?.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="font-mono text-[9.5px] uppercase text-slate-400">
                          Corridors Near {inspected.lngLabel}
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {aiBrief.strategicCorridors.map((c) => (
                            <div
                              key={c.name}
                              className="rounded-lg bg-[#07101C] border border-[#1A2D42] px-2.5 py-2 space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white text-[11.5px]">{c.name}</span>
                                <span className="font-mono text-[9px] text-teal-300">{c.role}</span>
                              </div>
                              <p className="text-[10.5px] text-slate-400 leading-snug">{c.alignmentNote}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] text-slate-300">
                      <span className="font-mono text-[9.5px] uppercase text-slate-400 mr-1.5">
                        IST Window:
                      </span>
                      {aiBrief.daylightWindowNote}
                    </p>

                    {aiBrief.watchAreas?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {aiBrief.watchAreas.map((w) => (
                          <span
                            key={w}
                            className="px-2 py-0.5 rounded border border-[#1E3B4D] bg-[#0B192B] text-[10px] text-slate-200"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Workspace Quick Jump Row */}
          {onNavigate && (
            <div className="pt-2 border-t border-[#1E293B] space-y-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400 px-0.5">
                Jump to Section
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
                {quickNavItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.section}
                      type="button"
                      onClick={() => {
                        onNavigate(item.section);
                        onClose();
                      }}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#1E2E44] bg-[#101B2D] hover:bg-[#172842] text-[11.5px] font-medium text-slate-100 transition-colors"
                    >
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <Icon className="h-3.5 w-3.5 text-teal-300 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="font-mono text-[9.5px] text-slate-500 shrink-0">
                        {item.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Pinned Footer */}
        <footer className="shrink-0 px-4 sm:px-6 py-2.5 sm:py-3 border-t border-[#1E293B] bg-[#08101C]/95 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400 tabular-nums">
            <span>{bearing.istDateLabel} · {bearing.istLabel}</span>
            <span className="hidden sm:inline text-slate-600">·</span>
            <span className="hidden sm:inline text-teal-300">Sun {bearing.solarLngLabel}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[#2B3B52] bg-[#111B2E] hover:bg-[#192842] text-xs font-medium text-slate-200 transition-colors"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleBackToMainMenu}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-xs font-medium text-white transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Main Menu
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
