import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Minus, Plus, Radar, TrainFront, Wifi } from 'lucide-react';
import type { MapPin } from '../types/intel';
import type { LiveEarthquakeItem, RealTimeAsset } from './MapWorkspace';
import type { LiveRouteDisplayMode } from '../utils/telemetry';
import type { GlobalRailCorridor } from '../data/globalRailCatalog';
import { resolveSatelliteTileUrl, type RealTimeSatelliteFeedId } from '../utils/satelliteFeeds';
import {
  GLOBAL_STRATEGIC_RIVERS,
  GLOBAL_MAJOR_LAKES,
  GLOBAL_STRATEGIC_AIRPORTS,
  GLOBAL_STRATEGIC_SEAPORTS,
  GLOBAL_ENERGY_SITES,
  GLOBAL_STRATEGIC_PIPELINES,
  GLOBAL_STRATEGIC_DAMS,
  GLOBAL_HIGHWAY_CORRIDORS,
  GLOBAL_TERRAIN_FEATURES,
  GLOBAL_ADMIN_POINTS,
  GLOBAL_RAIL_HUBS,
  GLOBAL_MARITIME_CHOKEPOINTS,
  GLOBAL_CRITICAL_INFRA,
  GLOBAL_SUBMARINE_CABLES,
  GLOBAL_DIPLOMATIC_SITES,
  GLOBAL_INDUSTRIAL_SITES,
  GLOBAL_CHANGE_DETECTION_SITES,
} from '../data/gisFeatureCatalog';
import { getDefaultActiveSubLayers, isSubLayerVisible } from '../utils/gisLayerHelpers';
import { WORLD_COUNTRIES, type WorldCountryRecord } from '../data/worldCountries';
import { WORLD_RAIL_STATIONS, RAIL_TYPE_BY_ID, type WorldRailStation } from '../data/globalAllRailTypes';
import { WORLD_AIRLINE_HUBS, AIRLINE_TYPE_BY_ID, type WorldAirlineHub } from '../data/globalAllAirlineTypes';
import type { SelectedGisFeatureInfo } from './MapWorkspace';
import type { GeotemporalAnomaly, SpatialOntologyEdge } from '../utils/geotemporalOntology';
import {
  buildConcentricRangeRings,
  type TaskingArcLink,
} from '../utils/gothamTaskingEngine';

interface TacticalRadarFallbackProps {
  assets: RealTimeAsset[];
  totalAssetsCount: number;
  pins: MapPin[];
  earthquakes: LiveEarthquakeItem[];
  showEarthquakes: boolean;
  showRailLines?: boolean;
  railCorridors?: GlobalRailCorridor[];
  onToggleRailLines?: () => void;
  activeGisLayers?: string[];
  activeSubLayers?: string[];
  selectedGisFeature?: SelectedGisFeatureInfo | null;
  onSelectGisFeature?: (feature: SelectedGisFeatureInfo) => void;
  onSelectWorldCountry?: (country: WorldCountryRecord) => void;
  onSelectRailStation?: (station: WorldRailStation) => void;
  onSelectAirlineHub?: (hub: WorldAirlineHub) => void;
  onCloseGisFeature?: () => void;
  onAddGisFeatureToPins?: (feature: SelectedGisFeatureInfo) => void;
  selectedAssetId: string | null;
  selectedPinId: string | null;
  routeMode: LiveRouteDisplayMode;
  satelliteFeed: RealTimeSatelliteFeedId;
  radarTileTemplate: string | null;
  dateIso?: string | null;
  spatialEdges?: SpatialOntologyEdge[];
  geotemporalAnomalies?: GeotemporalAnomaly[];
  selectedAnomalyId?: string | null;
  onSelectAnomaly?: (anomaly: GeotemporalAnomaly) => void;
  taskingArcs?: TaskingArcLink[];
  showRangeRings?: boolean;
  aoiCenter?: { lat: number; lng: number } | null;
  selectedTaskOrderId?: string | null;
  onSelectTaskOrder?: (orderId: string) => void;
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
  activeGisLayers = [],
  activeSubLayers,
  selectedGisFeature = null,
  onSelectGisFeature,
  onSelectWorldCountry,
  onSelectRailStation,
  onSelectAirlineHub,
  onCloseGisFeature,
  onAddGisFeatureToPins,
  selectedAssetId,
  selectedPinId,
  routeMode,
  satelliteFeed,
  radarTileTemplate,
  dateIso,
  spatialEdges = [],
  geotemporalAnomalies = [],
  selectedAnomalyId,
  onSelectAnomaly,
  taskingArcs = [],
  showRangeRings = false,
  aoiCenter = null,
  selectedTaskOrderId = null,
  onSelectTaskOrder,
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
          showRailLines && clampedZoom >= 3 && clampedZoom <= 18
            ? `/api/geoint/rail-tiles/standard/${clampedZoom}/${wrappedTx}/${ty}.png`
            : undefined;
        const overlayUrl =
          satelliteFeed !== 'none'
            ? resolveSatelliteTileUrl({
                feed: satelliteFeed,
                zoom: clampedZoom,
                x: wrappedTx,
                y: ty,
                radarTileTemplate,
                dateIso,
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
  }, [baseStyle, centerWorldX, centerWorldY, clampedZoom, dateIso, radarTileTemplate, satelliteFeed, showRailLines, size.height, size.width]);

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

        {/* Strategic Rivers & Canals GIS Layer (Cyan/Blue Vector Channels) */}
        {(() => {
          const effSubs = activeSubLayers ?? getDefaultActiveSubLayers();
          const showRivers = isSubLayerVisible(activeGisLayers, effSubs, 'rivers_water', 'water_rivers');
          const showCanals = isSubLayerVisible(activeGisLayers, effSubs, 'rivers_water', 'water_canals');
          if (!showRivers && !showCanals) return null;
          return (
            <g fill="none">
              {GLOBAL_STRATEGIC_RIVERS.filter((r) => (r.kind === 'canal' ? showCanals : showRivers)).map((river) => {
                const isCanal = river.kind === 'canal';
                const pts = river.path.map((pt) => projectPoint(pt.lat, pt.lng));
                const polyStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
                const midIdx = Math.floor(pts.length / 2);
                const midPt = pts[midIdx];
                return (
                  <g key={river.id}>
                    <polyline
                      points={polyStr}
                      stroke={isCanal ? '#06B6D4' : '#0284C7'}
                      strokeWidth={isCanal ? (clampedZoom >= 5 ? 3.2 : 2.1) : clampedZoom >= 5 ? 3.5 : 2.2}
                      strokeDasharray={isCanal ? '5 3' : undefined}
                      strokeOpacity={0.88}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectGisFeature?.({
                          id: river.id,
                          category: isCanal ? 'Strategic Canal' : 'River',
                          name: river.name,
                          secondaryLabel: river.basin,
                          lat: river.path[midIdx]?.lat ?? 0,
                          lng: river.path[midIdx]?.lng ?? 0,
                          attributes: [
                            { label: 'Type', value: isCanal ? 'Strategic Canal' : 'Major River' },
                            { label: 'Length', value: `${river.lengthKm.toLocaleString()} km` },
                            { label: 'Basin', value: river.basin },
                            { label: 'Riparian States', value: river.countries.join(', ') },
                            { label: 'Significance', value: river.significance },
                          ],
                          source: river.source,
                        });
                      }}
                    />
                    {midPt && midPt.x >= 10 && midPt.x <= size.width - 10 && midPt.y >= 10 && midPt.y <= size.height - 10 && (
                      <text
                        x={midPt.x}
                        y={midPt.y - 4}
                        fill={isCanal ? '#67E8F9' : '#38BDF8'}
                        fontSize={9}
                        fontFamily="monospace"
                        fontWeight="bold"
                        textAnchor="middle"
                        className="cursor-pointer select-none"
                      >
                        {isCanal ? '⇄ ' : '≈ '}
                        {river.name.split(' (')[0]}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* All 16 GIS Vector & Country Layers (Tactical Radar Mirror) */}
        {(() => {
          const effSubs = activeSubLayers ?? getDefaultActiveSubLayers();
          const vis = (parent: string, sub: string) => isSubLayerVisible(activeGisLayers, effSubs, parent, sub);
          const renderPoly = (
            id: string,
            path: Array<{ lat: number; lng: number }>,
            color: string,
            width: number,
            dash?: string,
            onClick?: (ev: React.MouseEvent) => void
          ) => {
            const pts = path
              .map((pt) => projectPoint(pt.lat, pt.lng))
              .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
              .join(' ');
            return (
              <polyline
                key={id}
                points={pts}
                fill="none"
                stroke={color}
                strokeWidth={width}
                strokeDasharray={dash}
                strokeOpacity={0.78}
                className={onClick ? 'cursor-pointer' : undefined}
                onClick={onClick}
              />
            );
          };

          return (
            <g>
              {vis('roads_net', 'roads_corridors') &&
                GLOBAL_HIGHWAY_CORRIDORS.map((h) => renderPoly(h.id, h.path, '#F97316', 1.5))}
              {vis('energy_grid', 'energy_pipelines') &&
                GLOBAL_STRATEGIC_PIPELINES.map((pl) => renderPoly(pl.id, pl.path, '#F59E0B', 1.6, '4 3'))}
              {vis('infra_public', 'infra_cables') &&
                GLOBAL_SUBMARINE_CABLES.map((cab) => renderPoly(cab.id, cab.path, '#22D3EE', 1.2, '3 3'))}

              {vis('admin_country', 'admin_country_all_nations') &&
                WORLD_COUNTRIES.map((c) => {
                  const p = projectPoint(c.lat, c.lng);
                  if (p.x < -25 || p.x > size.width + 25 || p.y < -25 || p.y > size.height + 25) return null;
                  return (
                    <g
                      key={`rc-${c.iso3}`}
                      transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectWorldCountry?.(c);
                      }}
                    >
                      <circle r={2} fill="#38BDF8" fillOpacity={0.85} />
                      {clampedZoom >= 3 && (
                        <text x={3} y={2.5} fill="#E2E8F0" fontSize={7} fontFamily="monospace">
                          {c.flag ? `${c.flag} ` : ''}{clampedZoom >= 5 ? c.name : c.iso2}
                        </text>
                      )}
                    </g>
                  );
                })}

              {vis('admin_country', 'admin_country_capitals') &&
                clampedZoom >= 4 &&
                WORLD_COUNTRIES.filter((c) => c.capital && c.capitalLat !== null && c.capitalLng !== null).map((c) => {
                  const p = projectPoint(c.capitalLat!, c.capitalLng!);
                  if (p.x < -25 || p.x > size.width + 25 || p.y < -25 || p.y > size.height + 25) return null;
                  return (
                    <circle
                      key={`rcap-${c.iso3}`}
                      cx={p.x}
                      cy={p.y}
                      r={2.1}
                      fill="#2DD4BF"
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectWorldCountry?.(c);
                      }}
                    />
                  );
                })}

              {GLOBAL_STRATEGIC_AIRPORTS.filter((apt) =>
                apt.type === 'Cargo Super-Hub'
                  ? vis('airports', 'air_cargo')
                  : apt.type === 'Strategic Gateway'
                  ? vis('airports', 'air_gateway')
                  : vis('airports', 'air_major')
              ).map((apt) => {
                const p = projectPoint(apt.lat, apt.lng);
                if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                return (
                  <g
                    key={apt.id}
                    transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectGisFeature?.({
                        id: apt.id,
                        category: 'Airport',
                        name: apt.name,
                        secondaryLabel: `${apt.iata} / ${apt.icao} · ${apt.city}, ${apt.country}`,
                        lat: apt.lat,
                        lng: apt.lng,
                        attributes: [
                          { label: 'IATA / ICAO', value: `${apt.iata} / ${apt.icao}` },
                          { label: 'City & Country', value: `${apt.city}, ${apt.country}` },
                          { label: 'Elevation', value: `${apt.elevationFt} ft` },
                          { label: 'Runways', value: `${apt.runwayCount}` },
                        ],
                        source: apt.source,
                      });
                    }}
                  >
                    <circle r={clampedZoom >= 4 ? 3.5 : 2.2} fill="#0284C7" stroke="#FFFFFF" strokeWidth={0.8} />
                    {clampedZoom >= 4 && (
                      <text x={5} y={3} fill="#7DD3FC" fontSize={8} fontFamily="monospace" fontWeight="bold">
                        ✈ {apt.iata}
                      </text>
                    )}
                  </g>
                );
              })}

              {GLOBAL_STRATEGIC_SEAPORTS.filter((port) =>
                port.category === 'Liquid Bulk / LNG'
                  ? vis('maritime_ports', 'port_bulk_lng')
                  : port.category === 'Strategic Chokepoint Port'
                  ? vis('maritime_ports', 'port_chokepoint')
                  : vis('maritime_ports', 'port_container')
              ).map((port) => {
                const p = projectPoint(port.lat, port.lng);
                if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                return (
                  <circle
                    key={port.id}
                    cx={p.x}
                    cy={p.y}
                    r={clampedZoom >= 4 ? 3.2 : 2}
                    fill="#059669"
                    stroke="#FFFFFF"
                    strokeWidth={0.8}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectGisFeature?.({
                        id: port.id,
                        category: 'Seaport',
                        name: port.name,
                        secondaryLabel: `${port.unlocode} · ${port.city}, ${port.country}`,
                        lat: port.lat,
                        lng: port.lng,
                        attributes: [
                          { label: 'UN/LOCODE', value: port.unlocode },
                          { label: 'Annual Volume', value: `${port.annualTeuMillions}M TEU` },
                        ],
                        source: port.source,
                      });
                    }}
                  />
                );
              })}

              {GLOBAL_ENERGY_SITES.filter((site) =>
                site.type === 'Nuclear Generation'
                  ? vis('energy_grid', 'energy_nuclear')
                  : site.type === 'LNG Liquefaction / Import'
                  ? vis('energy_grid', 'energy_lng')
                  : site.type === 'Refinery & Petrochemical'
                  ? vis('energy_grid', 'energy_refinery')
                  : site.type === 'Renewable Mega-Park'
                  ? vis('energy_grid', 'energy_renewables')
                  : vis('energy_grid', 'energy_pipelines')
              ).map((site) => {
                const p = projectPoint(site.lat, site.lng);
                if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                return (
                  <polygon
                    key={site.id}
                    transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
                    points="0,-3.5 3.5,2.5 -3.5,2.5"
                    fill="#D97706"
                    stroke="#FFFFFF"
                    strokeWidth={0.7}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectGisFeature?.({
                        id: site.id,
                        category: 'Energy Site',
                        name: site.name,
                        secondaryLabel: `${site.type} · ${site.country}`,
                        lat: site.lat,
                        lng: site.lng,
                        attributes: [{ label: 'Capacity', value: site.capacity }],
                        source: site.source,
                      });
                    }}
                  />
                );
              })}

              {GLOBAL_STRATEGIC_DAMS.filter((dam) =>
                dam.category === 'mega_hydro'
                  ? vis('dams_reservoirs', 'dam_mega_hydro')
                  : dam.category === 'coastal_barrier'
                  ? vis('dams_reservoirs', 'dam_barriers')
                  : vis('dams_reservoirs', 'dam_water_storage')
              ).map((dam) => {
                const p = projectPoint(dam.lat, dam.lng);
                if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                return (
                  <rect
                    key={dam.id}
                    x={p.x - 2.6}
                    y={p.y - 2.6}
                    width={5.2}
                    height={5.2}
                    fill="#4F46E5"
                    stroke="#FFFFFF"
                    strokeWidth={0.7}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectGisFeature?.({
                        id: dam.id,
                        category: 'Dam & Reservoir',
                        name: dam.name,
                        secondaryLabel: `${dam.river} · ${dam.country}`,
                        lat: dam.lat,
                        lng: dam.lng,
                        attributes: [{ label: 'Capacity', value: `${dam.installedCapacityMw} MW` }],
                        source: dam.source,
                      });
                    }}
                  />
                );
              })}

              {[
                ...GLOBAL_MAJOR_LAKES.filter(() => vis('rivers_water', 'water_lakes')).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#0EA5E9', cat: 'Lake', name: x.name, sec: `${x.areaKm2} km²`, src: x.source,
                })),
                ...GLOBAL_MARITIME_CHOKEPOINTS.filter(() => vis('shipping_lanes', 'ship_chokepoints')).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#F59E0B', cat: 'Maritime Chokepoint', name: x.name, sec: x.dailyFlow, src: x.source,
                })),
                ...GLOBAL_RAIL_HUBS.filter(() => vis('rail_net', 'rail_hubs')).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#10B981', cat: 'Rail Hub', name: x.name, sec: x.role, src: x.source,
                })),
                ...GLOBAL_TERRAIN_FEATURES.filter((x) =>
                  x.kind === 'peak' ? vis('terrain_elev', 'terrain_peaks') : x.kind === 'pass' ? vis('terrain_elev', 'terrain_passes') : vis('terrain_elev', 'terrain_trenches')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: x.kind === 'trench' ? '#38BDF8' : '#84CC16', cat: x.kind === 'peak' ? 'Mountain Peak' : x.kind === 'pass' ? 'Mountain Pass' : 'Ocean Trench', name: x.name, sec: `${x.elevationM} m`, src: x.source,
                })),
                ...GLOBAL_ADMIN_POINTS.filter((x) =>
                  x.kind === 'tripoint' ? vis('admin_country', 'admin_country_tripoints') : vis('admin_state', 'admin_state_capitals')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: x.kind === 'tripoint' ? '#F59E0B' : '#94A3B8', cat: x.kind === 'tripoint' ? 'Border Tri-Point' : 'State Capital', name: x.name, sec: x.region, src: x.source,
                })),
                ...GLOBAL_CRITICAL_INFRA.filter((x) =>
                  x.kind === 'cable_landing' ? vis('infra_public', 'infra_cables') : x.kind === 'spaceport' ? vis('infra_public', 'infra_spaceports') : x.kind === 'bridge_tunnel' ? vis('infra_public', 'infra_bridges') : vis('infra_public', 'infra_ixp_desal')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#22D3EE', cat: 'Critical Infrastructure', name: x.name, sec: x.capacityOrSpec, src: x.source,
                })),
                ...GLOBAL_DIPLOMATIC_SITES.filter((x) =>
                  x.kind === 'un_multilateral' ? vis('diplomatic', 'dip_un_intl') : vis('diplomatic', 'dip_regional')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#60A5FA', cat: 'Diplomatic HQ', name: x.name, sec: x.acronym, src: x.source,
                })),
                ...GLOBAL_INDUSTRIAL_SITES.filter((x) =>
                  x.kind === 'semiconductor' ? vis('facilities', 'fac_semis') : x.kind === 'aerospace' ? vis('facilities', 'fac_aero') : vis('facilities', 'fac_mfg_logistics')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#E879F9', cat: 'Industrial / Tech', name: x.name, sec: x.specialty, src: x.source,
                })),
                ...GLOBAL_CHANGE_DETECTION_SITES.filter((x) =>
                  x.kind === 'coastal_reclamation' ? vis('change_detect', 'chg_coastal') : x.kind === 'hydro_environmental' ? vis('change_detect', 'chg_hydro_env') : vis('change_detect', 'chg_urban_mega')
                ).map((x) => ({
                  id: x.id, lat: x.lat, lng: x.lng, fill: '#FB7185', cat: 'Change Benchmark', name: x.name, sec: `${x.baselineYear}→${x.comparisonYear}`, src: x.source,
                })),
              ].map((pt) => {
                const p = projectPoint(pt.lat, pt.lng);
                if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                return (
                  <circle
                    key={pt.id}
                    cx={p.x}
                    cy={p.y}
                    r={2.5}
                    fill={pt.fill}
                    stroke="#FFFFFF"
                    strokeWidth={0.6}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectGisFeature?.({
                        id: pt.id,
                        category: pt.cat,
                        name: pt.name,
                        secondaryLabel: pt.sec,
                        lat: pt.lat,
                        lng: pt.lng,
                        attributes: [{ label: 'Detail', value: pt.sec }],
                        source: pt.src,
                      });
                    }}
                  />
                );
              })}

              {/* World Rail Stations (All 10 Types) */}
              {vis('rail_net', 'rail_stations_all_types') &&
                WORLD_RAIL_STATIONS.map((st) => {
                  const p = projectPoint(st.lat, st.lng);
                  if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                  const cat = RAIL_TYPE_BY_ID[st.primaryType];
                  return (
                    <circle
                      key={`radar-wrs-${st.id}`}
                      cx={p.x}
                      cy={p.y}
                      r={st.liveFeed ? 3.5 : 2.8}
                      fill={cat?.color || '#10B981'}
                      stroke={st.liveFeed ? '#D1FAE5' : '#FFFFFF'}
                      strokeWidth={0.9}
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectRailStation?.(st);
                      }}
                    />
                  );
                })}

              {/* World Airline Hubs (All 10 Types) */}
              {activeGisLayers.includes('airports') &&
                WORLD_AIRLINE_HUBS.map((hub) => {
                  const p = projectPoint(hub.lat, hub.lng);
                  if (p.x < -30 || p.x > size.width + 30 || p.y < -30 || p.y > size.height + 30) return null;
                  const cat = AIRLINE_TYPE_BY_ID[hub.primaryType];
                  return (
                    <circle
                      key={`radar-wah-${hub.id}`}
                      cx={p.x}
                      cy={p.y}
                      r={3.2}
                      fill={cat?.color || '#38BDF8'}
                      stroke="#E0F2FE"
                      strokeWidth={0.9}
                      className="cursor-pointer"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectAirlineHub?.(hub);
                      }}
                    />
                  );
                })}
            </g>
          );
        })()}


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

        {/* Spatial Ontology Graph Relationship Edges */}
        {spatialEdges.map((edge) => {
          const p1 = projectPoint(edge.fromLat, edge.fromLng);
          const p2 = projectPoint(edge.toLat, edge.toLng);
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          return (
            <g key={`radar-edge-${edge.linkId}`} className="pointer-events-none">
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke="#14B8A6"
                strokeWidth={1.8}
                strokeDasharray="6 4"
                strokeOpacity={0.9}
              />
              <circle cx={p1.x} cy={p1.y} r={4} fill="#14B8A6" stroke="#FFFFFF" strokeWidth={1} />
              <circle cx={p2.x} cy={p2.y} r={4} fill="#14B8A6" stroke="#FFFFFF" strokeWidth={1} />
              <text
                x={midX}
                y={midY - 4}
                textAnchor="middle"
                fill="#5EEAD4"
                fontSize={9}
                fontWeight="bold"
                fontFamily="monospace"
              >
                {edge.relationship}
              </text>
            </g>
          );
        })}

        {/* Geotemporal Vessel Loitering & Construction Anomaly Dwell Rings */}
        {geotemporalAnomalies.map((anom) => {
          const p = projectPoint(anom.lat, anom.lng);
          if (p.x < -40 || p.x > size.width + 40 || p.y < -40 || p.y > size.height + 40) return null;
          const isSel = anom.id === selectedAnomalyId;
          const stroke = anom.kind === 'vessel_loitering' ? '#EF4444' : '#F59E0B';
          return (
            <g
              key={`radar-anom-${anom.id}`}
              transform={`translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`}
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectAnomaly?.(anom);
              }}
              className="cursor-pointer"
            >
              <circle
                r={isSel ? 24 : 18}
                fill={stroke}
                fillOpacity={isSel ? 0.2 : 0.1}
                stroke={stroke}
                strokeWidth={isSel ? 2.2 : 1.4}
                strokeDasharray="4 3"
              />
              <text
                y={-22}
                textAnchor="middle"
                fill={stroke}
                fontSize={9}
                fontWeight="bold"
                fontFamily="monospace"
              >
                {anom.kind === 'vessel_loitering' ? 'LOITER' : 'CHANGE'}
              </text>
            </g>
          );
        })}

        {/* Concentric AOI Range Rings */}
        {showRangeRings && aoiCenter && (() => {
          const focus = aoiCenter;
          const cp = projectPoint(focus.lat, focus.lng);
          const cosLat = Math.max(0.2, Math.cos((focus.lat * Math.PI) / 180));
          const rings = buildConcentricRangeRings([25, 50, 100, 250]);
          return (
            <g className="pointer-events-none">
              {rings.map((ring) => {
                const edgePt = projectPoint(focus.lat, focus.lng + ring.radiusKm / (111.32 * cosLat));
                const rPx = Math.abs(edgePt.x - cp.x);
                if (rPx < 8 || rPx > 1400) return null;
                return (
                  <g key={`radar-ring-${ring.radiusKm}`}>
                    <circle
                      cx={cp.x}
                      cy={cp.y}
                      r={rPx}
                      fill="none"
                      stroke={ring.strokeColor}
                      strokeOpacity={ring.opacity}
                      strokeWidth={1.1}
                      strokeDasharray={ring.dash ? '5 4' : undefined}
                    />
                    <text
                      x={cp.x + 4}
                      y={cp.y - rPx + 10}
                      fill={ring.strokeColor}
                      fillOpacity={0.9}
                      fontSize={9}
                      fontFamily="monospace"
                    >
                      {ring.label}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* Cross-Domain Sensor Tasking Arcs & Footprint Rings */}
        {taskingArcs.map((arc) => {
          const pFrom = projectPoint(arc.fromLat, arc.fromLng);
          const pTo = projectPoint(arc.toLat, arc.toLng);
          const cosLat = Math.max(0.2, Math.cos((arc.toLat * Math.PI) / 180));
          const edgeFp = projectPoint(arc.toLat, arc.toLng + arc.footprintRadiusKm / (111.32 * cosLat));
          const fpPx = Math.max(10, Math.min(220, Math.abs(edgeFp.x - pTo.x)));
          const midX = (pFrom.x + pTo.x) / 2;
          const midY = (pFrom.y + pTo.y) / 2 - Math.min(90, Math.hypot(pTo.x - pFrom.x, pTo.y - pFrom.y) * 0.2);
          const isSel = arc.orderId === selectedTaskOrderId;
          return (
            <g
              key={`radar-task-${arc.orderId}`}
              className="cursor-pointer"
              onClick={(ev) => {
                ev.stopPropagation();
                onSelectTaskOrder?.(arc.orderId);
              }}
            >
              <circle
                cx={pTo.x}
                cy={pTo.y}
                r={fpPx}
                fill={arc.color}
                fillOpacity={isSel ? 0.14 : 0.07}
                stroke={arc.color}
                strokeWidth={isSel ? 1.8 : 1.1}
                strokeDasharray="4 3"
              />
              <path
                d={`M ${pFrom.x.toFixed(1)},${pFrom.y.toFixed(1)} Q ${midX.toFixed(1)},${midY.toFixed(1)} ${pTo.x.toFixed(1)},${pTo.y.toFixed(1)}`}
                fill="none"
                stroke={arc.color}
                strokeWidth={isSel ? 2.4 : 1.6}
                className="gotham-arc-flow"
                strokeOpacity={isSel ? 1 : 0.85}
              />
              <circle cx={pFrom.x} cy={pFrom.y} r={3.5} fill={arc.color} stroke="#040812" strokeWidth={1} />
              <circle cx={pTo.x} cy={pTo.y} r={4.5} fill="none" stroke={arc.color} strokeWidth={1.6} />
              <text
                x={pTo.x}
                y={pTo.y - fpPx - 4}
                textAnchor="middle"
                fill={arc.color}
                fontSize={9}
                fontWeight="bold"
                fontFamily="monospace"
              >
                {arc.modality} · {arc.toName.slice(0, 18)}
              </text>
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
      {/* Tactical GIS Feature Intelligence Card */}
      {selectedGisFeature && (
        <div className="absolute bottom-14 left-4 z-30 w-72 bg-[#0B1528]/95 border border-sky-500/50 rounded-xl shadow-2xl p-3 text-slate-100 font-sans backdrop-blur-md">
          <div className="flex items-center justify-between border-b border-slate-700/80 pb-1.5 mb-2">
            <span className="text-[10px] font-mono uppercase font-bold text-sky-400 bg-sky-950 px-2 py-0.5 rounded border border-sky-800">
              {selectedGisFeature.category}
            </span>
            <button
              type="button"
              onClick={onCloseGisFeature}
              className="text-slate-400 hover:text-white p-0.5"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          </div>
          <h4 className="font-bold text-xs text-white leading-snug">{selectedGisFeature.name}</h4>
          {selectedGisFeature.secondaryLabel && (
            <p className="text-[11px] text-sky-300 font-mono mt-0.5">{selectedGisFeature.secondaryLabel}</p>
          )}
          <div className="mt-2 bg-slate-900/80 border border-slate-800 rounded p-1.5 text-[10px] space-y-1">
            {selectedGisFeature.attributes.map((attr, i) => (
              <div key={i} className="flex justify-between gap-1.5">
                <span className="text-slate-400">{attr.label}:</span>
                <span className="text-slate-200 font-semibold text-right">{attr.value}</span>
              </div>
            ))}
          </div>
          <div className="text-[9px] text-slate-400 border-t border-slate-800 mt-2 pt-1 font-mono">
            Source: {selectedGisFeature.source}
          </div>
          {onAddGisFeatureToPins && (
            <button
              type="button"
              onClick={() => onAddGisFeatureToPins(selectedGisFeature)}
              className="w-full mt-2 py-1 px-2 rounded bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-semibold font-mono"
            >
              + Save as Case Pin
            </button>
          )}
        </div>
      )}
    </div>
  );
}
