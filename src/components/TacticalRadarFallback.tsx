import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Minus, Plus, Radar, TrainFront, Wifi } from 'lucide-react';
import type { MapPin } from '../types/intel';
import type { LiveEarthquakeItem, RealTimeAsset } from './MapWorkspace';
import type { LiveRouteDisplayMode } from '../utils/telemetry';
import type { GlobalRailCorridor } from '../data/globalRailCatalog';
import { resolveSatelliteTileUrl, type RealTimeSatelliteFeedId } from '../utils/satelliteFeeds';

interface TacticalRadarFallbackProps {
  assets: RealTimeAsset[];
  totalAssetsCount: number;
  pins: MapPin[];
  earthquakes: LiveEarthquakeItem[];
  showEarthquakes: boolean;
  showRailLines?: boolean;
  railCorridors?: GlobalRailCorridor[];
  onToggleRailLines?: () => void;
  selectedAssetId: string | null;
  selectedPinId: string | null;
  routeMode: LiveRouteDisplayMode;
  satelliteFeed: RealTimeSatelliteFeedId;
  radarTileTemplate: string | null;
  center: { lat: number; lng: number };
  zoom: number;
  dropMode: boolean;
  reasonLabel: string;
  canRestoreGoogleMap?: boolean;
  onRestoreGoogleMap?: () => void;
  onCameraChange: (center: { lat: number; lng: number }, zoom: number) => void;
  onSelectAsset: (asset: RealTimeAsset) => void;
  onSelectPin: (pinId: string) => void;
  onMapDropClick: (lat: number, lng: number) => void;
}

const TILE_SIZE = 256;

function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

function lngToWorldX(lng: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  return ((lng + 180) / 360) * scale;
}

function latToWorldY(lat: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const sinLat = Math.sin((clampLat(lat) * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return y * scale;
}

function worldToLng(wx: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  return wrapLng((wx / scale) * 360 - 180);
}

function worldToLat(wy: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const y = 0.5 - wy / scale;
  const lat = (90 - (360 * Math.atan(Math.exp(-y * 2 * Math.PI))) / Math.PI);
  return clampLat(lat);
}

function getAssetFill(asset: RealTimeAsset): string {
  if (asset.type === 'Satellite') return '#A855F7';
  if (asset.type === 'Train') return asset.scope === 'international' ? '#EC4899' : '#10B981';
  if (asset.military) return '#EF4444';
  if (asset.type === 'Vessel') return asset.verifiedLive === false ? '#0284C7' : '#38BDF8';
  if (asset.type === 'Submarine') return '#10B981';
  return asset.scope === 'international' ? '#F97316' : '#FBBF24';
}

export function TacticalRadarFallback({
  assets,
  totalAssetsCount,
  pins,
  earthquakes,
  showEarthquakes,
  showRailLines = false,
  railCorridors = [],
  onToggleRailLines,
  selectedAssetId,
  selectedPinId,
  routeMode,
  satelliteFeed,
  radarTileTemplate,
  center,
  zoom,
  dropMode,
  reasonLabel,
  canRestoreGoogleMap,
  onRestoreGoogleMap,
  onCameraChange,
  onSelectAsset,
  onSelectPin,
  onMapDropClick,
}: TacticalRadarFallbackProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 1100, height: 680 });
  const [baseStyle, setBaseStyle] = useState<'esri-dark' | 'esri-imagery'>('esri-dark');
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startLat: number;
    startLng: number;
  } | null>(null);

  const clampedZoom = Math.max(2, Math.min(14, Math.round(zoom)));

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const centerWorldX = lngToWorldX(center.lng, clampedZoom);
  const centerWorldY = latToWorldY(center.lat, clampedZoom);

  const projectPoint = (lat: number, lng: number) => {
    const worldWidth = TILE_SIZE * Math.pow(2, clampedZoom);
    let dx = lngToWorldX(lng, clampedZoom) - centerWorldX;
    if (dx > worldWidth / 2) dx -= worldWidth;
    if (dx < -worldWidth / 2) dx += worldWidth;
    const dy = latToWorldY(lat, clampedZoom) - centerWorldY;
    return {
      x: size.width / 2 + dx,
      y: size.height / 2 + dy,
    };
  };

  const visibleTiles = useMemo(() => {
    const n = Math.pow(2, clampedZoom);
    const minWx = centerWorldX - size.width / 2;
    const maxWx = centerWorldX + size.width / 2;
    const minWy = centerWorldY - size.height / 2;
    const maxWy = centerWorldY + size.height / 2;
    const startTx = Math.floor(minWx / TILE_SIZE);
    const endTx = Math.floor(maxWx / TILE_SIZE);
    const startTy = Math.max(0, Math.floor(minWy / TILE_SIZE));
    const endTy = Math.min(n - 1, Math.floor(maxWy / TILE_SIZE));

    const tiles: Array<{
      key: string;
      x: number;
      y: number;
      url: string;
      labelUrl?: string;
      railUrl?: string;
      overlayUrl?: string;
    }> = [];

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const wrappedTx = ((tx % n) + n) % n;
        const px = size.width / 2 + (tx * TILE_SIZE - centerWorldX);
        const py = size.height / 2 + (ty * TILE_SIZE - centerWorldY);
        const url =
          baseStyle === 'esri-imagery'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${clampedZoom}/${ty}/${wrappedTx}`
            : `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${clampedZoom}/${ty}/${wrappedTx}`;
        const labelUrl =
          baseStyle === 'esri-dark'
            ? `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/${clampedZoom}/${ty}/${wrappedTx}`
            : undefined;
        const railUrl =
          showRailLines && clampedZoom >= 3 && clampedZoom <= 16
            ? `https://a.tiles.openrailwaymap.org/standard/${clampedZoom}/${wrappedTx}/${ty}.png`
            : undefined;
        const overlayUrl =
          satelliteFeed !== 'none'
            ? resolveSatelliteTileUrl({
                feed: satelliteFeed,
                zoom: clampedZoom,
                x: wrappedTx,
                y: ty,
                radarTileTemplate,
              })
            : undefined;
        tiles.push({
          key: `${clampedZoom}-${tx}-${ty}`,
          x: px,
          y: py,
          url,
          labelUrl,
          railUrl,
          overlayUrl,
        });
      }
    }
    return tiles;
  }, [baseStyle, centerWorldX, centerWorldY, clampedZoom, radarTileTemplate, satelliteFeed, showRailLines, size.height, size.width]);

  const graticuleLines = useMemo(() => {
    const step = clampedZoom >= 6 ? 10 : clampedZoom >= 4 ? 15 : 30;
    const lats: number[] = [];
    for (let lat = -60; lat <= 75; lat += step) lats.push(lat);
    const lngs: number[] = [];
    for (let lng = -150; lng <= 180; lng += step) lngs.push(lng);
    return { lats, lngs };
  }, [clampedZoom]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startLat: center.lat,
      startLng: center.lng,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d || !d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      d.moved = true;
    }
    if (!d.moved) return;
    const startWx = lngToWorldX(d.startLng, clampedZoom);
    const startWy = latToWorldY(d.startLat, clampedZoom);
    const nextLng = worldToLng(startWx - dx, clampedZoom);
    const nextLat = worldToLat(startWy - dy, clampedZoom);
    onCameraChange({ lat: nextLat, lng: nextLng }, clampedZoom);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved && dropMode) {
      const rect = e.currentTarget.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const wx = centerWorldX + (clickX - size.width / 2);
      const wy = centerWorldY + (clickY - size.height / 2);
      onMapDropClick(worldToLat(wy, clampedZoom), worldToLng(wx, clampedZoom));
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const delta = e.deltaY < 0 ? 1 : -1;
    const nextZoom = Math.max(2, Math.min(14, clampedZoom + delta));
    if (nextZoom !== clampedZoom) {
      onCameraChange(center, nextZoom);
    }
  };

  return (
    <div
      ref={containerRef}
      data-testid="tactical-radar-fallback"
      className="relative w-full h-full bg-[#060D1A] overflow-hidden select-none"
    >
      <svg
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className={`w-full h-full block ${dropMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
      >
        {/* Base Map Grid Tiles (Esri Dark Gray + Labels or Esri World Imagery) */}
        <g opacity={0.9}>
          {visibleTiles.map((t) => (
            <g key={t.key}>
              <image href={t.url} x={t.x} y={t.y} width={TILE_SIZE} height={TILE_SIZE} preserveAspectRatio="none" />
              {t.labelUrl && (
                <image
                  href={t.labelUrl}
                  x={t.x}
                  y={t.y}
                  width={TILE_SIZE}
                  height={TILE_SIZE}
                  opacity={0.75}
                  preserveAspectRatio="none"
                />
              )}
              {t.railUrl && (
                <image
                  href={t.railUrl}
                  x={t.x}
                  y={t.y}
                  width={TILE_SIZE}
                  height={TILE_SIZE}
                  opacity={0.92}
                  preserveAspectRatio="none"
                />
              )}
              {t.overlayUrl && (
                <image
                  href={t.overlayUrl}
                  x={t.x}
                  y={t.y}
                  width={TILE_SIZE}
                  height={TILE_SIZE}
                  opacity={0.75}
                  preserveAspectRatio="none"
                />
              )}
            </g>
          ))}
        </g>

        {/* Cartographic Graticule Overlay */}
        <g stroke="rgba(56, 189, 248, 0.14)" strokeWidth={1}>
          {graticuleLines.lats.map((lat) => {
            const p = projectPoint(lat, center.lng);
            if (p.y < -20 || p.y > size.height + 20) return null;
            return (
              <g key={`lat-${lat}`}>
                <line x1={0} y1={p.y} x2={size.width} y2={p.y} strokeDasharray={lat === 0 ? undefined : '4 6'} />
                <text x={12} y={p.y - 4} fill="rgba(148, 163, 184, 0.45)" fontSize={9} fontFamily="monospace">
                  {lat === 0 ? '0° EQ' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`}
                </text>
              </g>
            );
          })}
          {graticuleLines.lngs.map((lng) => {
            const p = projectPoint(0, lng);
            if (p.x < -20 || p.x > size.width + 20) return null;
            return (
              <g key={`lng-${lng}`}>
                <line x1={p.x} y1={0} x2={p.x} y2={size.height} strokeDasharray="4 6" />
              </g>
            );
          })}
        </g>

        {/* Detailed Vector Railway Lines (Domestic Emerald & International Fuchsia) */}
        {showRailLines && railCorridors.length > 0 && (
          <g fill="none">
            {railCorridors.map((corridor) => {
              const pts = corridor.waypoints.map((w) => projectPoint(w.lat, w.lng));
              const polyStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              const isIntl = corridor.scope === 'international';
              const stroke = isIntl ? '#F472B6' : '#34D399';
              return (
                <g key={corridor.id}>
                  <polyline
                    points={polyStr}
                    stroke="#020617"
                    strokeWidth={isIntl ? 4.4 : 3.2}
                    strokeOpacity={0.65}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <polyline
                    points={polyStr}
                    stroke={stroke}
                    strokeWidth={isIntl ? 2.4 : 1.7}
                    strokeOpacity={0.9}
                    strokeDasharray={isIntl ? '7 3' : '4 3'}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {clampedZoom >= 4 &&
                    pts.map((pt, idx) =>
                      pt.x >= -15 && pt.x <= size.width + 15 && pt.y >= -15 && pt.y <= size.height + 15 ? (
                        <circle
                          key={`${corridor.id}-st-${idx}`}
                          cx={pt.x}
                          cy={pt.y}
                          r={clampedZoom >= 6 ? 2.6 : 1.7}
                          fill="#FFFFFF"
                          stroke={stroke}
                          strokeWidth={1}
                        />
                      ) : null
                    )}
                </g>
              );
            })}
          </g>
        )}

        {/* Active Asset Trails / Orbital Arcs */}
        <g fill="none">
          {assets.map((asset) => {
            const showTrail =
              routeMode === 'all' || (routeMode === 'selected' && asset.id === selectedAssetId);
            if (!showTrail || asset.trail.length < 2) return null;
            const pts: string[] = [];
            for (let i = 0; i < asset.trail.length; i++) {
              const cur = projectPoint(asset.trail[i].lat, asset.trail[i].lng);
              if (i > 0) {
                const prev = projectPoint(asset.trail[i - 1].lat, asset.trail[i - 1].lng);
                if (Math.abs(cur.x - prev.x) > size.width * 0.55) continue;
              }
              pts.push(`${cur.x.toFixed(1)},${cur.y.toFixed(1)}`);
            }
            if (pts.length < 2) return null;
            const isSel = asset.id === selectedAssetId;
            return (
              <polyline
                key={`trail-${asset.id}`}
                points={pts.join(' ')}
                stroke={getAssetFill(asset)}
                strokeWidth={isSel ? 2.6 : 1.3}
                strokeOpacity={isSel ? 0.95 : 0.45}
                strokeDasharray={asset.type === 'Satellite' ? '5 4' : asset.type === 'Train' ? '6 3' : undefined}
              />
            );
          })}
        </g>

        {/* Live Earthquakes */}
        {showEarthquakes &&
          earthquakes.map((eq) => {
            const p = projectPoint(eq.lat, eq.lng);
            if (p.x < -20 || p.x > size.width + 20 || p.y < -20 || p.y > size.height + 20) return null;
            const r = Math.max(4, Math.min(18, eq.mag * 2.2));
            const stroke = eq.mag >= 5.5 ? '#EF4444' : eq.mag >= 4.5 ? '#F97316' : '#FACC15';
            return (
              <circle
                key={`eq-${eq.id}`}
                cx={p.x}
                cy={p.y}
                r={r}
                fill={stroke}
                fillOpacity={0.2}
                stroke={stroke}
                strokeWidth={1.2}
              />
            );
          })}

        {/* Saved GEOINT Collection Pins */}
        {pins.map((pin) => {
          const p = projectPoint(pin.lat, pin.lng);
          if (p.x < -20 || p.x > size.width + 20 || p.y < -20 || p.y > size.height + 20) return null;
          const isSel = pin.id === selectedPinId;
          return (
            <g
              key={pin.id}
              transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectPin(pin.id);
              }}
              className="cursor-pointer"
            >
              <circle r={isSel ? 9 : 6} fill="#0F4C5C" stroke="#FFFFFF" strokeWidth={isSel ? 2.5 : 1.5} />
              <circle r={2} fill="#FFFFFF" />
            </g>
          );
        })}

        {/* Live Planes, Vessels, Military & Satellites */}
        {assets.map((asset) => {
          const p = projectPoint(asset.lat, asset.lng);
          if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
          const isSel = asset.id === selectedAssetId;
          const fill = getAssetFill(asset);
          return (
            <g
              key={asset.id}
              transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectAsset(asset);
              }}
              className="cursor-pointer"
            >
              {isSel && <circle r={15} fill="none" stroke="#FFFFFF" strokeWidth={1.5} strokeDasharray="3 2" />}
              {asset.type === 'Satellite' ? (
                <>
                  <circle r={isSel ? 8 : 6} fill={fill} stroke="#FFFFFF" strokeWidth={1.4} />
                  <circle r={11} fill="none" stroke="#C084FC" strokeWidth={0.9} strokeOpacity={0.7} />
                  <text
                    x={10}
                    y={3}
                    fill="#E9D5FF"
                    fontSize={9}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {asset.callsign.split(' ')[0]}
                  </text>
                </>
              ) : asset.type === 'Airborne' ? (
                <g transform={`rotate(${Math.round(asset.heading || 0)})`}>
                  <polygon
                    points="0,-8 6,6 0,3 -6,6"
                    fill={fill}
                    stroke={asset.scope === 'international' ? '#FFFFFF' : '#0F172A'}
                    strokeWidth={isSel ? 1.8 : 1.1}
                  />
                </g>
              ) : asset.type === 'Train' ? (
                <g>
                  {asset.verifiedLive && (
                    <circle r={9.5} fill="none" stroke={fill} strokeWidth={1.1} strokeOpacity={0.55} />
                  )}
                  <rect
                    x={-6}
                    y={-6}
                    width={12}
                    height={12}
                    rx={3}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth={isSel ? 2 : 1.2}
                  />
                  <circle cx={0} cy={-1} r={2.2} fill="#FFFFFF" />
                  <rect x={-3} y={2.2} width={6} height={1.4} rx={0.5} fill="#FFFFFF" />
                </g>
              ) : (
                <polygon
                  points="0,-6 6,0 0,6 -6,0"
                  fill={fill}
                  stroke="#FFFFFF"
                  strokeWidth={isSel ? 1.8 : 1}
                />
              )}
              {isSel && asset.type !== 'Satellite' && (
                <text
                  x={11}
                  y={3}
                  fill="#FFFFFF"
                  fontSize={10}
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {asset.callsign}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Top-Left Tactical Radar Status + Layer Switch */}
      <div className="absolute top-16 left-3 z-20 flex flex-wrap items-center gap-1.5 pointer-events-auto">
        <div className="px-2.5 py-1.5 rounded-lg bg-[#08101E]/92 border border-teal-500/40 text-[10px] font-mono text-slate-200 flex items-center gap-2 shadow-lg">
          <Radar className="h-3.5 w-3.5 text-teal-400" />
          <span className="font-bold text-teal-300">TACTICAL RADAR</span>
          <span className="text-slate-500">·</span>
          <span>
            {assets.length}/{totalAssetsCount} live targets
          </span>
          <span className="hidden md:inline text-slate-500">({reasonLabel})</span>
        </div>

        <button
          type="button"
          onClick={() => setBaseStyle((s) => (s === 'esri-dark' ? 'esri-imagery' : 'esri-dark'))}
          className="px-2.5 py-1.5 rounded-lg bg-[#08101E]/92 hover:bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-200 font-semibold shadow"
        >
          Base: {baseStyle === 'esri-dark' ? 'Esri Dark' : 'Esri Satellite'}
        </button>

        {onToggleRailLines && (
          <button
            type="button"
            onClick={onToggleRailLines}
            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-semibold flex items-center gap-1 shadow transition-colors ${
              showRailLines
                ? 'bg-emerald-950/90 border-emerald-400/60 text-emerald-200'
                : 'bg-[#08101E]/92 hover:bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <TrainFront className="h-3 w-3" />
            <span>Rail Lines: {showRailLines ? 'ON' : 'OFF'}</span>
          </button>
        )}

        {canRestoreGoogleMap && onRestoreGoogleMap && (
          <button
            type="button"
            onClick={onRestoreGoogleMap}
            className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-[10px] font-mono font-semibold flex items-center gap-1 shadow"
          >
            <Wifi className="h-3 w-3" />
            <span>Switch to Google Map</span>
          </button>
        )}
      </div>

      {/* Bottom-Right Zoom Controls */}
      <div className="absolute bottom-4 right-3 z-20 flex flex-col gap-1 pointer-events-auto">
        <button
          type="button"
          aria-label="Zoom in radar"
          onClick={() => onCameraChange(center, Math.min(14, clampedZoom + 1))}
          className="h-8 w-8 rounded-lg bg-[#08101E]/92 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Zoom out radar"
          onClick={() => onCameraChange(center, Math.max(2, clampedZoom - 1))}
          className="h-8 w-8 rounded-lg bg-[#08101E]/92 hover:bg-slate-800 border border-slate-700 text-white flex items-center justify-center shadow"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Reset global radar view"
          onClick={() => onCameraChange({ lat: 24, lng: 18 }, 2)}
          className="h-8 w-8 rounded-lg bg-[#08101E]/92 hover:bg-slate-800 border border-slate-700 text-teal-300 flex items-center justify-center shadow"
        >
          <Globe2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
