import React, { useMemo, useState } from 'react';
import {
  Globe,
  Printer,
  Download,
  Upload,
  Info,
  Check,
  X,
  Layers,
  Search,
  Compass,
  ChevronRight,
  ChevronDown,
  Crosshair,
} from 'lucide-react';
import { GEOINT_LAYERS_CATALOG } from '../utils/geointAtlas';
import {
  GIS_LAYER_DEFINITIONS,
  type GisLayerGroup,
  type UnifiedGisSearchItem,
} from '../data/gisFeatureCatalog';
import {
  getItemCountByLayer,
  getItemsForLayer,
  searchAllGisFeatures,
} from '../utils/gisLayerHelpers';
import type { RealTimeSatelliteFeedId } from '../utils/satelliteFeeds';

export const UNIFIED_GIS_LAYERS = GIS_LAYER_DEFINITIONS;

interface GeointAtlasPanelProps {
  currentFeed: RealTimeSatelliteFeedId;
  onSelectFeed: (feed: RealTimeSatelliteFeedId) => void;
  onExportGeoJson: () => void;
  onExportKml: () => void;
  onImportGeoJsonText: (jsonText: string) => void;
  onPrintLayout: () => void;
  onNotify: (msg: string) => void;
  zoomLevel: number;
  centerCoords: { lat: number; lng: number };
  activeGisLayers: string[];
  activeSubLayers?: string[];
  onToggleGisLayer: (layerId: string) => void;
  onToggleSubLayer?: (subLayerId: string) => void;
  onToggleAllGisLayers?: (enable: boolean) => void;
  onFocusFeature?: (item: UnifiedGisSearchItem) => void;
  onCenterCoords: (lat: number, lng: number) => void;
  externalOpen?: boolean;
  onCloseExternal?: () => void;
}

const GROUPS: GisLayerGroup[] = [
  'Base & Intelligence',
  'Terrain & Boundaries',
  'Transport & Maritime',
  'Infrastructure & Water',
];

export function GeointAtlasPanel({
  currentFeed,
  onSelectFeed,
  onExportGeoJson,
  onExportKml,
  onImportGeoJsonText,
  onPrintLayout,
  onNotify,
  zoomLevel,
  centerCoords,
  activeGisLayers,
  activeSubLayers,
  onToggleGisLayer,
  onToggleSubLayer,
  onToggleAllGisLayers,
  onFocusFeature,
  onCenterCoords,
  externalOpen,
  onCloseExternal,
}: GeointAtlasPanelProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'imagery' | 'gis' | 'tools' | 'metadata'>('gis');
  const [selectedLayerId, setSelectedLayerId] = useState<string>(GEOINT_LAYERS_CATALOG[0].id);
  const [layerSearch, setLayerSearch] = useState('');
  const [expandedLayerIds, setExpandedLayerIds] = useState<Record<string, boolean>>({});

  // Coordinate Search State
  const [coordQuery, setCoordQuery] = useState('');
  const [coordError, setCoordError] = useState<string | null>(null);

  // Accordion groups for GIS layers
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    'Base & Intelligence': true,
    'Terrain & Boundaries': true,
    'Transport & Maritime': true,
    'Infrastructure & Water': true,
  });

  const itemCounts = useMemo(() => getItemCountByLayer(), []);
  const allSubLayerIds = useMemo(
    () => GIS_LAYER_DEFINITIONS.flatMap((l) => l.subLayers.map((s) => s.id)),
    []
  );
  const effectiveSubLayers = activeSubLayers ?? allSubLayerIds;

  const searchResults = useMemo(() => searchAllGisFeatures(layerSearch, 45), [layerSearch]);
  const totalCatalogItems = useMemo(
    () => Object.values(itemCounts).reduce((sum, n) => sum + n, 0),
    [itemCounts]
  );

  const toggleGroup = (name: string) => {
    setExpandedGroups((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  const toggleLayerDetails = (layerId: string) => {
    setExpandedLayerIds((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  };

  const handleCoordSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setCoordError(null);
    const cleaned = coordQuery.trim();
    const match = cleaned.match(/^([-+]?\d{1,2}(?:\.\d+)?)[,\s]+([-+]?\d{1,3}(?:\.\d+)?)$/);
    if (!match) {
      setCoordError('Invalid format. Enter decimal: e.g. 51.954, 4.022');
      return;
    }
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setCoordError('Latitude [-90, 90], Longitude [-180, 180].');
      return;
    }
    onCenterCoords(lat, lng);
    onNotify(`Centered map on coordinates: ${lat.toFixed(4)}°, ${lng.toFixed(4)}°`);
    setCoordQuery('');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result;
      if (typeof text === 'string') {
        try {
          onImportGeoJsonText(text);
          onNotify(`Successfully imported geographic file: ${file.name}`);
        } catch (err) {
          onNotify(`Failed to parse file: ${err instanceof Error ? err.message : 'Invalid format'}`);
        }
      }
    };
    reader.readAsText(file);
  };

  const handleSelectSearchItem = (item: UnifiedGisSearchItem) => {
    if (onFocusFeature) {
      onFocusFeature(item);
    } else {
      onCenterCoords(item.lat, item.lng);
    }
    onNotify(`Focused ${item.name} (${item.category})`);
    handleClose();
  };

  const activeModalOpen = externalOpen || isOpen;
  const handleClose = () => {
    if (onCloseExternal) onCloseExternal();
    setIsOpen(false);
  };

  const selectedLayerMeta =
    GEOINT_LAYERS_CATALOG.find((l) => l.id === selectedLayerId) || GEOINT_LAYERS_CATALOG[0];

  const allOn = activeGisLayers.length === UNIFIED_GIS_LAYERS.length;

  return (
    <>
      {/* Compact Trigger only if standalone (not externally controlled) */}
      {externalOpen === undefined && !isOpen && (
        <div className="absolute bottom-3 left-3 z-25">
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className="h-6 px-2 rounded-md bg-slate-900/92 hover:bg-slate-800 text-white border border-slate-700 shadow-md flex items-center gap-1 text-[10px] leading-none font-medium whitespace-nowrap"
            title="Open Unified GEOINT & GIS Workstation"
          >
            <Layers className="h-3 w-3 text-teal-400 shrink-0" />
            <span>GIS</span>
            <span className="font-mono text-[9px] text-teal-300">{activeGisLayers.length}/16</span>
          </button>
        </div>
      )}

      {/* Unified Modal / Drawer */}
      {activeModalOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-slate-950/45 backdrop-blur-[2px]" onClick={handleClose} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Unified GEOINT & 16-Layer GIS Workstation"
            className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(600px,95vw)] max-h-[88vh] flex flex-col bg-slate-900 text-white border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-700 px-4 py-3 shrink-0 bg-slate-900">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="h-4.5 w-4.5 text-teal-400 shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-slate-100 truncate">
                    Unified GEOINT &amp; 16-Layer GIS Workstation
                  </h3>
                  <p className="text-[10.5px] text-slate-400 truncate">
                    {activeGisLayers.length}/16 layers · {effectiveSubLayers.length}/{allSubLayerIds.length} sub-layers · {totalCatalogItems} catalog features
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onPrintLayout()}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] text-slate-200 inline-flex items-center gap-1"
                  title="Print Map Layout"
                >
                  <Printer className="h-3.5 w-3.5 text-teal-400" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close workstation"
                  className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Sub-tabs */}
            <div className="flex items-center gap-1 bg-slate-800/80 mx-4 mt-3 p-1 rounded-lg text-[11px] font-medium shrink-0">
              {(
                [
                  { id: 'gis', label: `16 Layers (${activeGisLayers.length})` },
                  { id: 'imagery', label: 'Satellite & Mosaics' },
                  { id: 'tools', label: 'Coords & Export' },
                  { id: 'metadata', label: 'Transparency' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex-1 py-1.5 px-2 rounded transition-colors text-center ${
                    activeTab === tab.id
                      ? 'bg-[#0F4C5C] text-white shadow font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto desk-scroll px-4 py-3 space-y-3">
              {/* Tab 1: Full 16-Layer GIS Stack with Sub-Layer Toggles & Feature Browser */}
              {activeTab === 'gis' && (
                <div className="space-y-2.5">
                  {/* Search + Select All */}
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={layerSearch}
                        onChange={(e) => setLayerSearch(e.target.value)}
                        placeholder={`Search all ${totalCatalogItems} GIS features (e.g. TSMC, Suez, Hormuz, UN, Everest)…`}
                        className="w-full bg-slate-950/90 border border-slate-700 rounded-lg pl-8 pr-7 py-1.5 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-500"
                      />
                      {layerSearch && (
                        <button
                          type="button"
                          onClick={() => setLayerSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                          aria-label="Clear search"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (onToggleAllGisLayers) {
                          onToggleAllGisLayers(!allOn);
                        } else if (allOn) {
                          UNIFIED_GIS_LAYERS.forEach((l) => {
                            if (activeGisLayers.includes(l.id)) onToggleGisLayer(l.id);
                          });
                        } else {
                          UNIFIED_GIS_LAYERS.forEach((l) => {
                            if (!activeGisLayers.includes(l.id)) onToggleGisLayer(l.id);
                          });
                        }
                      }}
                      className="text-teal-400 hover:text-teal-300 border border-teal-800/80 bg-teal-950/60 hover:bg-teal-900/50 rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0"
                    >
                      {allOn ? 'Clear All' : 'Enable All 16'}
                    </button>
                  </div>

                  {/* Live Search Results across ALL 16 layers */}
                  {layerSearch.trim() !== '' && (
                    <div className="border border-teal-700/60 rounded-lg bg-slate-950/80 p-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-mono text-teal-300 px-1">
                        <span>Search Matches ({searchResults.length})</span>
                        <span className="text-slate-400">Click to fly to feature</span>
                      </div>
                      {searchResults.length === 0 ? (
                        <p className="text-[11px] text-slate-400 px-1 py-2">No GIS features matched “{layerSearch}”.</p>
                      ) : (
                        <div className="max-h-56 overflow-y-auto desk-scroll divide-y divide-slate-800/80">
                          {searchResults.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectSearchItem(item)}
                              className="w-full py-1.5 px-1.5 text-left hover:bg-slate-800/80 rounded flex items-center justify-between gap-2 transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="text-[11px] font-semibold text-white truncate">{item.name}</p>
                                <p className="text-[9.5px] font-mono text-slate-400 truncate">
                                  {item.category} · {item.secondaryLabel}
                                </p>
                              </div>
                              <Crosshair className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Grouped 16-Layer Accordion with Sub-layer Toggles & Full Component Lists */}
                  <div className="space-y-2.5">
                    {GROUPS.map((groupName) => {
                      const groupLayers = UNIFIED_GIS_LAYERS.filter((l) => l.group === groupName);
                      const isExpanded = expandedGroups[groupName] !== false;
                      const groupActive = groupLayers.filter((l) => activeGisLayers.includes(l.id)).length;

                      return (
                        <div key={groupName} className="border border-slate-700/80 rounded-lg overflow-hidden bg-slate-800/35">
                          <button
                            type="button"
                            onClick={() => toggleGroup(groupName)}
                            className="w-full px-3 py-2 bg-slate-800/90 hover:bg-slate-800 flex items-center justify-between text-left text-xs font-semibold text-slate-200"
                          >
                            <div className="flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-teal-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                              )}
                              <span>{groupName}</span>
                            </div>
                            <span className="bg-teal-950 text-teal-300 border border-teal-800 font-mono text-[10px] px-2 py-0.5 rounded">
                              {groupActive}/{groupLayers.length} on
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="p-2 space-y-1.5 bg-slate-900/55 divide-y divide-slate-800/80">
                              {groupLayers.map((layer) => {
                                const isOn = activeGisLayers.includes(layer.id);
                                const isDetailOpen = !!expandedLayerIds[layer.id];
                                const featureCount = itemCounts[layer.id] || 0;
                                const activeSubCount = layer.subLayers.filter((s) =>
                                  effectiveSubLayers.includes(s.id)
                                ).length;
                                const layerItems = isDetailOpen ? getItemsForLayer(layer.id) : [];

                                return (
                                  <div key={layer.id} className="pt-2 first:pt-0 space-y-1.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <label className="flex items-start gap-2 cursor-pointer min-w-0 flex-1">
                                        <input
                                          type="checkbox"
                                          checked={isOn}
                                          onChange={() => onToggleGisLayer(layer.id)}
                                          className="mt-0.5 rounded border-slate-600 text-[#0F4C5C] focus:ring-0"
                                        />
                                        <div className="space-y-0.5 min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <p
                                              className={`text-xs font-medium leading-tight ${
                                                isOn ? 'text-white font-semibold' : 'text-slate-300'
                                              }`}
                                            >
                                              {layer.label}
                                            </p>
                                            <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700/80">
                                              {layer.hasTiles ? 'Tiles' : ''}
                                              {layer.hasTiles && featureCount > 0 ? ' + ' : ''}
                                              {featureCount > 0 ? `${featureCount} items` : ''}
                                            </span>
                                          </div>
                                          <p className="text-[10px] text-slate-400 leading-snug">{layer.description}</p>
                                        </div>
                                      </label>

                                      <button
                                        type="button"
                                        onClick={() => toggleLayerDetails(layer.id)}
                                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono border transition-colors ${
                                          isDetailOpen
                                            ? 'bg-teal-950 border-teal-600 text-teal-200'
                                            : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
                                        }`}
                                        aria-expanded={isDetailOpen}
                                        title={`Toggle sub-layers and inspect all ${layer.label} components`}
                                      >
                                        <span>
                                          {activeSubCount}/{layer.subLayers.length}
                                        </span>
                                        {isDetailOpen ? (
                                          <ChevronDown className="h-3 w-3" />
                                        ) : (
                                          <ChevronRight className="h-3 w-3" />
                                        )}
                                      </button>
                                    </div>

                                    {/* Expanded Sub-Layer Toggles & Detailed Component Browser */}
                                    {isDetailOpen && (
                                      <div className="ml-5 pl-2.5 border-l-2 border-teal-700/60 space-y-2 py-1">
                                        {layer.tileSource && (
                                          <p className="text-[9.5px] font-mono text-teal-300/90">
                                            Tile Service: {layer.tileSource}
                                          </p>
                                        )}

                                        {/* Independent Sub-Layer Checkboxes */}
                                        <div className="space-y-1">
                                          <p className="text-[9.5px] uppercase tracking-wider font-mono text-slate-400">
                                            Sub-Layer Toggles
                                          </p>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                            {layer.subLayers.map((sub) => {
                                              const subOn = isOn && effectiveSubLayers.includes(sub.id);
                                              const subItemCount = layerItems.filter(
                                                (it) => it.subLayerId === sub.id
                                              ).length;
                                              return (
                                                <label
                                                  key={sub.id}
                                                  className={`flex items-start gap-2 p-1.5 rounded border cursor-pointer text-[10.5px] transition-colors ${
                                                    subOn
                                                      ? 'bg-slate-800/90 border-teal-700/70 text-white'
                                                      : 'bg-slate-950/60 border-slate-800 text-slate-400'
                                                  }`}
                                                >
                                                  <input
                                                    type="checkbox"
                                                    checked={effectiveSubLayers.includes(sub.id)}
                                                    onChange={() => {
                                                      if (onToggleSubLayer) {
                                                        onToggleSubLayer(sub.id);
                                                      } else {
                                                        onToggleGisLayer(layer.id);
                                                      }
                                                    }}
                                                    className="mt-0.5 rounded border-slate-600 text-teal-500 focus:ring-0"
                                                  />
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5">
                                                      <span
                                                        className="inline-block h-2 w-2 rounded-full shrink-0"
                                                        style={{ backgroundColor: sub.color }}
                                                      />
                                                      <span className="font-semibold leading-tight truncate">
                                                        {sub.label}
                                                      </span>
                                                      {subItemCount > 0 && (
                                                        <span className="font-mono text-[9px] text-slate-400 ml-auto shrink-0">
                                                          {subItemCount}
                                                        </span>
                                                      )}
                                                    </div>
                                                    <p className="text-[9.5px] text-slate-400 leading-tight mt-0.5">
                                                      {sub.description}
                                                    </p>
                                                  </div>
                                                </label>
                                              );
                                            })}
                                          </div>
                                        </div>

                                        {/* Complete List of Features inside this Layer */}
                                        {layerItems.length > 0 && (
                                          <div className="space-y-1">
                                            <p className="text-[9.5px] uppercase tracking-wider font-mono text-slate-400">
                                              All Components ({layerItems.length})
                                            </p>
                                            <div className="max-h-40 overflow-y-auto desk-scroll rounded border border-slate-800 bg-slate-950/75 divide-y divide-slate-800/80">
                                              {layerItems.map((it) => (
                                                <button
                                                  key={it.id}
                                                  type="button"
                                                  onClick={() => handleSelectSearchItem(it)}
                                                  className="w-full px-2 py-1.5 text-left hover:bg-slate-800/90 flex items-center justify-between gap-2 transition-colors"
                                                >
                                                  <div className="min-w-0">
                                                    <p className="text-[10.5px] font-medium text-slate-100 truncate">
                                                      {it.name}
                                                    </p>
                                                    <p className="text-[9px] font-mono text-slate-400 truncate">
                                                      {it.secondaryLabel} · {it.source}
                                                    </p>
                                                  </div>
                                                  <Crosshair className="h-3 w-3 text-teal-400 shrink-0" />
                                                </button>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 2: Satellite & Imagery Mosaics */}
              {activeTab === 'imagery' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400">
                    Select openly licensed satellite mosaics, historical comparison archives, or thermal observation layers.
                  </p>
                  <div className="space-y-2">
                    {GEOINT_LAYERS_CATALOG.map((layer) => {
                      const isActive =
                        (layer.satelliteFeedId && currentFeed === layer.satelliteFeedId) ||
                        (!layer.satelliteFeedId && currentFeed === 'none' && layer.id === 'layer-esri-imagery');

                      return (
                        <div
                          key={layer.id}
                          onClick={() => {
                            setSelectedLayerId(layer.id);
                            if (layer.satelliteFeedId) {
                              onSelectFeed(layer.satelliteFeedId);
                              onNotify(`Activated imagery: ${layer.name}`);
                            }
                          }}
                          className={`p-3 rounded-lg border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                            isActive
                              ? 'bg-teal-950/60 border-teal-500 text-white shadow-md'
                              : 'bg-slate-800/50 border-slate-700/80 text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-xs truncate">{layer.name}</span>
                              {isActive && <Check className="h-3.5 w-3.5 text-teal-400 shrink-0" />}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 flex flex-wrap gap-x-2">
                              <span>{layer.provider}</span>
                              <span>·</span>
                              <span>{layer.resolution}</span>
                              <span>·</span>
                              <span className="text-teal-300">{layer.acquisitionDate}</span>
                            </div>
                          </div>
                          <span className="text-[9px] font-mono px-2 py-0.5 rounded bg-slate-700/80 text-slate-300 uppercase shrink-0">
                            {layer.category}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 3: Coordinate Search & GeoJSON/KML Tools */}
              {activeTab === 'tools' && (
                <div className="space-y-4">
                  <form onSubmit={handleCoordSearch} className="space-y-2 bg-slate-800/60 p-3 rounded-xl border border-slate-700">
                    <label className="block text-xs font-semibold text-slate-200">
                      Coordinate Centering Search (Decimal Degrees)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={coordQuery}
                        onChange={(e) => setCoordQuery(e.target.value)}
                        placeholder="e.g. 51.954, 4.022"
                        className="flex-1 bg-slate-900 border border-slate-700 rounded px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-teal-500"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium shrink-0 inline-flex items-center gap-1.5"
                      >
                        <Compass className="h-4 w-4" />
                        Center Map
                      </button>
                    </div>
                    {coordError && <p className="text-[11px] text-red-400">{coordError}</p>}
                  </form>

                  <div className="space-y-2 bg-slate-800/60 p-3 rounded-xl border border-slate-700">
                    <span className="text-xs font-semibold text-slate-200 block">Geographic File Import &amp; Export</span>
                    <p className="text-[11px] text-slate-400">
                      Import external GeoJSON or KML point features to instantly plot pins on the tactical map, or export current workspace overlays.
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <label className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium inline-flex items-center justify-center gap-1.5 text-slate-200 cursor-pointer transition-colors">
                        <Upload className="h-3.5 w-3.5 text-teal-400" />
                        <span>Import File</span>
                        <input type="file" accept=".geojson,.json,.kml" onChange={handleFileUpload} className="hidden" />
                      </label>
                      <button
                        type="button"
                        onClick={onExportGeoJson}
                        className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium inline-flex items-center justify-center gap-1.5 text-slate-200 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5 text-teal-400" />
                        Export GeoJSON
                      </button>
                      <button
                        type="button"
                        onClick={onExportKml}
                        className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-medium inline-flex items-center justify-center gap-1.5 text-slate-200 transition-colors"
                      >
                        <Globe className="h-3.5 w-3.5 text-teal-400" />
                        Export KML
                      </button>
                    </div>
                  </div>

                  <div className="font-mono text-[11px] bg-slate-950/80 p-3 rounded-xl border border-slate-800 flex items-center justify-between">
                    <span className="text-slate-400">Active Center: {centerCoords.lat.toFixed(4)}°, {centerCoords.lng.toFixed(4)}°</span>
                    <span className="text-teal-400 font-semibold">Zoom Level {zoomLevel}</span>
                  </div>
                </div>
              )}

              {/* Tab 4: Data Transparency & Provenance Metadata */}
              {activeTab === 'metadata' && (
                <div className="space-y-3 bg-slate-800/80 border border-slate-700 rounded-xl p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-teal-300 border-b border-slate-700 pb-2">
                    <Info className="h-4 w-4 shrink-0" />
                    <span className="truncate">{selectedLayerMeta.name} Provenance &amp; Limitations</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 font-mono text-slate-300 text-[11px]">
                    <div>
                      <span className="text-slate-500 block text-[10px]">Data Provider</span>
                      <span className="truncate block font-semibold text-white">{selectedLayerMeta.provider}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">Acquisition Date</span>
                      <span className="text-teal-400 font-semibold">{selectedLayerMeta.acquisitionDate}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">Spatial Resolution</span>
                      <span className="font-semibold">{selectedLayerMeta.resolution}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[10px]">Last Refreshed</span>
                      <span className="font-semibold">{selectedLayerMeta.lastRefresh}</span>
                    </div>
                  </div>

                  <div className="space-y-1 pt-1 border-t border-slate-700 font-mono text-[11px]">
                    <span className="text-slate-500 block">Licensing Information:</span>
                    <p className="text-slate-200 bg-slate-900 p-2 rounded border border-slate-700">
                      {selectedLayerMeta.license}
                    </p>
                  </div>

                  <div className="space-y-1 font-mono text-[11px]">
                    <span className="text-slate-500 block">Known Limitations &amp; Constraints:</span>
                    <p className="text-amber-200 bg-amber-950/40 p-2 rounded border border-amber-900/60">
                      {selectedLayerMeta.limitations}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
