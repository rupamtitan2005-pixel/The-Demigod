/**
 * Authentic Global GIS Feature Catalog for Meridian GEOINT Laboratory
 * Complete real-world datasets covering all 16 GIS layers and their toggleable sub-layers.
 * All records are publicly documented reference locations with explicit source attribution.
 */

export type GisLayerGroup =
  | 'Base & Intelligence'
  | 'Terrain & Boundaries'
  | 'Transport & Maritime'
  | 'Infrastructure & Water';

export interface GisSubLayerDef {
  id: string;
  parentLayerId: string;
  label: string;
  description: string;
  color: string;
}

export interface GisLayerDefinition {
  id: string;
  label: string;
  group: GisLayerGroup;
  description: string;
  hasTiles?: boolean;
  tileSource?: string;
  subLayers: GisSubLayerDef[];
}

export interface StrategicRiver {
  id: string;
  name: string;
  kind: 'river' | 'canal';
  basin: string;
  lengthKm: number;
  countries: string[];
  path: Array<{ lat: number; lng: number }>;
  significance: string;
  source: string;
}

export interface StrategicLake {
  id: string;
  name: string;
  kind: 'lake' | 'inland_sea';
  countries: string[];
  lat: number;
  lng: number;
  areaKm2: number;
  maxDepthM: number;
  significance: string;
  source: string;
}

export interface StrategicAirport {
  id: string;
  icao: string;
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  elevationFt: number;
  runwayCount: number;
  type: 'Major International' | 'Cargo Super-Hub' | 'Strategic Gateway';
  source: string;
}

export interface StrategicSeaport {
  id: string;
  unlocode: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  annualTeuMillions: number;
  category: 'Container Super-Hub' | 'Liquid Bulk / LNG' | 'Strategic Chokepoint Port';
  source: string;
}

export interface StrategicEnergySite {
  id: string;
  name: string;
  type:
    | 'Nuclear Generation'
    | 'LNG Liquefaction / Import'
    | 'Refinery & Petrochemical'
    | 'Strategic Pipeline Hub'
    | 'Renewable Mega-Park';
  country: string;
  lat: number;
  lng: number;
  capacity: string;
  source: string;
}

export interface StrategicPipeline {
  id: string;
  name: string;
  commodity: 'Crude Oil' | 'Natural Gas';
  lengthKm: number;
  capacity: string;
  countries: string[];
  path: Array<{ lat: number; lng: number }>;
  source: string;
}

export interface StrategicDamReservoir {
  id: string;
  name: string;
  category: 'mega_hydro' | 'water_storage' | 'coastal_barrier';
  river: string;
  country: string;
  lat: number;
  lng: number;
  installedCapacityMw: number;
  reservoirVolumeKm3: number;
  source: string;
}

export interface StrategicHighwayCorridor {
  id: string;
  name: string;
  region: string;
  lengthKm: number;
  countries: string[];
  path: Array<{ lat: number; lng: number }>;
  source: string;
}

export interface StrategicTerrainFeature {
  id: string;
  name: string;
  kind: 'peak' | 'pass' | 'trench';
  range: string;
  country: string;
  lat: number;
  lng: number;
  elevationM: number; // negative for ocean trenches
  significance: string;
  source: string;
}

export interface StrategicAdminPoint {
  id: string;
  name: string;
  kind: 'tripoint' | 'state_capital';
  region: string;
  countries: string[];
  lat: number;
  lng: number;
  significance: string;
  source: string;
}

export interface StrategicRailHub {
  id: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  role: string;
  source: string;
}

export interface MaritimeChokepoint {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
  widthKm: string;
  dailyFlow: string;
  significance: string;
  source: string;
}

export interface CriticalInfraSite {
  id: string;
  name: string;
  kind: 'cable_landing' | 'spaceport' | 'bridge_tunnel' | 'ixp_desal';
  city: string;
  country: string;
  lat: number;
  lng: number;
  capacityOrSpec: string;
  source: string;
}

export interface SubmarineCableRoute {
  id: string;
  name: string;
  lengthKm: number;
  capacityTbps: string;
  path: Array<{ lat: number; lng: number }>;
  source: string;
}

export interface DiplomaticSite {
  id: string;
  name: string;
  acronym: string;
  kind: 'un_multilateral' | 'regional_security';
  city: string;
  country: string;
  lat: number;
  lng: number;
  mandate: string;
  source: string;
}

export interface IndustrialTechSite {
  id: string;
  name: string;
  kind: 'semiconductor' | 'aerospace' | 'manufacturing_logistics';
  city: string;
  country: string;
  lat: number;
  lng: number;
  specialty: string;
  source: string;
}

export interface ChangeDetectionBenchmark {
  id: string;
  name: string;
  kind: 'coastal_reclamation' | 'hydro_environmental' | 'urban_mega';
  country: string;
  lat: number;
  lng: number;
  baselineYear: string;
  comparisonYear: string;
  observedChange: string;
  source: string;
}

export interface UnifiedGisSearchItem {
  id: string;
  layerId: string;
  subLayerId: string;
  category: string;
  name: string;
  secondaryLabel: string;
  lat: number;
  lng: number;
  attributes: Array<{ label: string; value: string }>;
  source: string;
}

/* ============================================================================
 * 16-LAYER UNIFIED GIS REGISTRY WITH INDEPENDENT SUB-LAYER TOGGLES
 * ========================================================================== */

export const GIS_LAYER_DEFINITIONS: GisLayerDefinition[] = [
  {
    id: 'sat_base',
    label: 'Satellite Imagery',
    group: 'Base & Intelligence',
    description: 'Optical satellite basemap with toggleable map labels.',
    hasTiles: true,
    tileSource: 'Google Maps Hybrid / Satellite',
    subLayers: [
      { id: 'sat_hybrid_labels', parentLayerId: 'sat_base', label: 'Base Place Labels', description: 'Show city, road & country labels over satellite.', color: '#38BDF8' },
    ],
  },
  {
    id: 'diplomatic',
    label: 'Diplomatic & Missions',
    group: 'Base & Intelligence',
    description: 'UN agencies, multilateral HQs & security alliances.',
    subLayers: [
      { id: 'dip_un_intl', parentLayerId: 'diplomatic', label: 'UN & Multilateral HQs', description: 'UN, IAEA, WHO, WTO, ICJ, IMF & UNESCO seats.', color: '#60A5FA' },
      { id: 'dip_regional', parentLayerId: 'diplomatic', label: 'Regional & Security Alliances', description: 'NATO, EU, AU, ASEAN, SCO, BRICS, GCC & SAARC.', color: '#A78BFA' },
    ],
  },
  {
    id: 'change_detect',
    label: 'Change Detection Markers',
    group: 'Base & Intelligence',
    description: 'Multi-date satellite observation benchmarks.',
    subLayers: [
      { id: 'chg_coastal', parentLayerId: 'change_detect', label: 'Coastal Reclamation & Ports', description: 'Land reclamation, new ports & canal expansions.', color: '#F472B6' },
      { id: 'chg_hydro_env', parentLayerId: 'change_detect', label: 'Hydrological & Env. Shifts', description: 'Reservoir impoundment & lake shrinkage sites.', color: '#FB7185' },
      { id: 'chg_urban_mega', parentLayerId: 'change_detect', label: 'New Capitals & Mega-Projects', description: 'Large-scale urban & infrastructure footprints.', color: '#E879F9' },
    ],
  },
  {
    id: 'admin_country',
    label: 'Country Boundaries',
    group: 'Terrain & Boundaries',
    description: 'All 250 nations & territories, capitals & border tri-points.',
    hasTiles: true,
    tileSource: 'Esri World Boundaries & Places (PNG)',
    subLayers: [
      { id: 'admin_country_tiles', parentLayerId: 'admin_country', label: 'Sovereign Border Overlay', description: 'Esri international boundary & place tiles.', color: '#CBD5E1' },
      { id: 'admin_country_all_nations', parentLayerId: 'admin_country', label: 'All 250 Nations & Territories', description: 'Complete global country markers with live World Bank dossiers.', color: '#38BDF8' },
      { id: 'admin_country_capitals', parentLayerId: 'admin_country', label: 'All National Capitals', description: 'Capital cities with exact coordinates for every nation.', color: '#2DD4BF' },
      { id: 'admin_country_tripoints', parentLayerId: 'admin_country', label: 'Border Tri-Points & Corridors', description: 'Strategic multi-nation junctions & corridors.', color: '#F59E0B' },
    ],
  },
  {
    id: 'admin_state',
    label: 'State / District Lines',
    group: 'Terrain & Boundaries',
    description: 'Sub-national administrative lines & regional capitals.',
    hasTiles: true,
    tileSource: 'Esri World Boundaries Alternate (PNG)',
    subLayers: [
      { id: 'admin_state_tiles', parentLayerId: 'admin_state', label: 'State / Province Border Tiles', description: 'Sub-national administrative boundaries overlay.', color: '#94A3B8' },
      { id: 'admin_state_capitals', parentLayerId: 'admin_state', label: 'Key Sub-National Capitals', description: 'Major federal state & provincial capitals.', color: '#CBD5E1' },
    ],
  },
  {
    id: 'terrain_elev',
    label: 'Elevation & Terrain',
    group: 'Terrain & Boundaries',
    description: 'Relief shading, major peaks, passes & ocean trenches.',
    hasTiles: true,
    tileSource: 'Esri World Hillshade (JPEG)',
    subLayers: [
      { id: 'terrain_hillshade', parentLayerId: 'terrain_elev', label: 'Relief Hillshade Overlay', description: 'Global elevation & slope shading tiles.', color: '#A3E635' },
      { id: 'terrain_peaks', parentLayerId: 'terrain_elev', label: 'Major Peaks & Summits', description: 'Highest continental summits & stratovolcanoes.', color: '#84CC16' },
      { id: 'terrain_passes', parentLayerId: 'terrain_elev', label: 'Strategic Mountain Passes', description: 'Key alpine/Himalayan transit passes & plateaus.', color: '#FACC15' },
      { id: 'terrain_trenches', parentLayerId: 'terrain_elev', label: 'Ocean Trenches & Ridges', description: 'Deep bathymetric trenches & mid-ocean ridges.', color: '#38BDF8' },
    ],
  },
  {
    id: 'roads_net',
    label: 'Road & Highway Network',
    group: 'Transport & Maritime',
    description: 'Arterial highways & transcontinental freight corridors.',
    hasTiles: true,
    tileSource: 'Esri World Transportation (PNG)',
    subLayers: [
      { id: 'roads_tiles', parentLayerId: 'roads_net', label: 'Highway Network Tiles', description: 'Global paved road & expressway overlay.', color: '#FB923C' },
      { id: 'roads_corridors', parentLayerId: 'roads_net', label: 'Strategic Freight Highways', description: 'Transcontinental road corridor polylines.', color: '#F97316' },
    ],
  },
  {
    id: 'rail_net',
    label: 'Railway Corridors',
    group: 'Transport & Maritime',
    description: 'All rail types: HSR, diesel, freight, metro, tram, monorail, steam, rack & maglev.',
    hasTiles: true,
    tileSource: 'OpenRailwayMap (ODbL / CC-BY-SA, via proxy)',
    subLayers: [
      { id: 'rail_orm_standard', parentLayerId: 'rail_net', label: 'Detailed Track Tiles', description: 'Live OpenRailwayMap standard rail tracks, yards, trams, metro & narrow-gauge.', color: '#F59E0B' },
      { id: 'rail_orm_maxspeed', parentLayerId: 'rail_net', label: 'Line Speed Overlay (km/h)', description: 'Color-coded maximum permitted railway track speeds.', color: '#EF4444' },
      { id: 'rail_orm_electrification', parentLayerId: 'rail_net', label: 'Electrification Overlay', description: 'AC/DC voltage & non-electrified railway infrastructure.', color: '#38BDF8' },
      { id: 'rail_orm_gauge', parentLayerId: 'rail_net', label: 'Track Gauge Overlay (mm)', description: 'Broad, standard, meter & narrow-gauge lines worldwide.', color: '#A855F7' },
      { id: 'rail_orm_signals', parentLayerId: 'rail_net', label: 'Signals Overlay', description: 'Detailed trackside signals (visible at high zoom).', color: '#22C55E' },
      { id: 'rail_stations_all_types', parentLayerId: 'rail_net', label: 'All-Types Stations & Boards', description: 'Global HSR, diesel, freight, metro, tram, monorail, steam, rack & maglev stations.', color: '#F97316' },
      { id: 'rail_intl', parentLayerId: 'rail_net', label: 'International Rail Corridors', description: 'Cross-border freight & passenger rail routes.', color: '#10B981' },
      { id: 'rail_domestic', parentLayerId: 'rail_net', label: 'Domestic Trunk & HSR Lines', description: 'National high-speed & trunk railway networks.', color: '#34D399' },
      { id: 'rail_hubs', parentLayerId: 'rail_net', label: 'Intermodal Rail Junctions', description: 'Major dry-ports, terminals & gauge-change hubs.', color: '#6EE7B7' },
    ],
  },
  {
    id: 'airports',
    label: 'Airports & Runways',
    group: 'Transport & Maritime',
    description: 'International, cargo super-hub & strategic airfields.',
    subLayers: [
      { id: 'air_major', parentLayerId: 'airports', label: 'Major International Hubs', description: 'Primary global passenger aviation hubs.', color: '#38BDF8' },
      { id: 'air_cargo', parentLayerId: 'airports', label: 'Cargo Super-Hubs', description: 'High-tonnage airfreight logistics hubs.', color: '#0EA5E9' },
      { id: 'air_gateway', parentLayerId: 'airports', label: 'Strategic & Remote Gateways', description: 'High-altitude, island & polar refueling hubs.', color: '#7DD3FC' },
    ],
  },
  {
    id: 'maritime_ports',
    label: 'Ports & Harbors',
    group: 'Transport & Maritime',
    description: 'Container, LNG/bulk & chokepoint seaports + seamarks.',
    hasTiles: true,
    tileSource: 'OpenSeaMap Seamarks (PNG)',
    subLayers: [
      { id: 'port_seamarks', parentLayerId: 'maritime_ports', label: 'Nautical Seamarks Overlay', description: 'OpenSeaMap coastal buoys, channels & harbors.', color: '#2DD4BF' },
      { id: 'port_container', parentLayerId: 'maritime_ports', label: 'Container Super-Hubs', description: 'Top global deep-water container terminals.', color: '#10B981' },
      { id: 'port_bulk_lng', parentLayerId: 'maritime_ports', label: 'Liquid Bulk & LNG Ports', description: 'Major hydrocarbon & mineral export ports.', color: '#14B8A6' },
      { id: 'port_chokepoint', parentLayerId: 'maritime_ports', label: 'Strategic Chokepoint Ports', description: 'Canal-approach & strait logistics terminals.', color: '#059669' },
    ],
  },
  {
    id: 'shipping_lanes',
    label: 'Shipping Corridors',
    group: 'Transport & Maritime',
    description: 'Maritime trunk routes, chokepoints & ocean reference.',
    hasTiles: true,
    tileSource: 'Esri World Ocean Reference (PNG)',
    subLayers: [
      { id: 'ship_trunks', parentLayerId: 'shipping_lanes', label: 'Maritime Trunk Lanes', description: 'Major intercontinental shipping routes.', color: '#38BDF8' },
      { id: 'ship_chokepoints', parentLayerId: 'shipping_lanes', label: 'Strategic Chokepoints', description: 'Global straits, canals & transit bottlenecks.', color: '#F59E0B' },
      { id: 'ship_ocean_labels', parentLayerId: 'shipping_lanes', label: 'Ocean Bathymetry Labels', description: 'Esri ocean basin, sea & ridge reference tiles.', color: '#0EA5E9' },
    ],
  },
  {
    id: 'infra_public',
    label: 'Critical Infrastructure',
    group: 'Infrastructure & Water',
    description: 'Submarine cables, spaceports, mega-bridges & IXPs.',
    subLayers: [
      { id: 'infra_cables', parentLayerId: 'infra_public', label: 'Subsea Fiber Cables & CLS', description: 'Transoceanic cable routes & landing stations.', color: '#22D3EE' },
      { id: 'infra_spaceports', parentLayerId: 'infra_public', label: 'Spaceports & Launch Sites', description: 'Orbital launch complexes worldwide.', color: '#C084FC' },
      { id: 'infra_bridges', parentLayerId: 'infra_public', label: 'Mega-Bridges & Tunnels', description: 'Strategic crossings & subsea rail tunnels.', color: '#94A3B8' },
      { id: 'infra_ixp_desal', parentLayerId: 'infra_public', label: 'IXP Hubs & Desalination', description: 'Core internet exchanges & water plants.', color: '#67E8F9' },
    ],
  },
  {
    id: 'energy_grid',
    label: 'Energy & Power Grid',
    group: 'Infrastructure & Water',
    description: 'Nuclear, LNG, refineries, pipelines & renewable parks.',
    subLayers: [
      { id: 'energy_nuclear', parentLayerId: 'energy_grid', label: 'Nuclear Power Plants', description: 'Major nuclear generation complexes.', color: '#FBBF24' },
      { id: 'energy_lng', parentLayerId: 'energy_grid', label: 'LNG Terminals', description: 'Liquefaction & regasification hubs.', color: '#F59E0B' },
      { id: 'energy_refinery', parentLayerId: 'energy_grid', label: 'Refineries & Petrochemical', description: 'Mega refining & processing complexes.', color: '#D97706' },
      { id: 'energy_pipelines', parentLayerId: 'energy_grid', label: 'Strategic Pipelines', description: 'Major oil & gas transmission corridors.', color: '#FB923C' },
      { id: 'energy_renewables', parentLayerId: 'energy_grid', label: 'Renewable Mega-Parks', description: 'Utility-scale solar & offshore wind arrays.', color: '#84CC16' },
    ],
  },
  {
    id: 'rivers_water',
    label: 'Rivers & Watersheds',
    group: 'Infrastructure & Water',
    description: 'Major rivers, strategic canals & inland water bodies.',
    subLayers: [
      { id: 'water_rivers', parentLayerId: 'rivers_water', label: 'Major World Rivers', description: '27 primary navigable & transboundary rivers.', color: '#0284C7' },
      { id: 'water_canals', parentLayerId: 'rivers_water', label: 'Strategic Canals & Seaways', description: 'Panama, Suez, Kiel, Corinth & St. Lawrence.', color: '#06B6D4' },
      { id: 'water_lakes', parentLayerId: 'rivers_water', label: 'Major Lakes & Inland Seas', description: 'Caspian, Baikal, Great Lakes, Victoria, etc.', color: '#38BDF8' },
    ],
  },
  {
    id: 'dams_reservoirs',
    label: 'Dams & Reservoirs',
    group: 'Infrastructure & Water',
    description: 'Hydropower megadams, storage & flood barriers.',
    subLayers: [
      { id: 'dam_mega_hydro', parentLayerId: 'dams_reservoirs', label: 'Mega Hydropower (≥4 GW)', description: 'Highest-output hydroelectric complexes.', color: '#818CF8' },
      { id: 'dam_water_storage', parentLayerId: 'dams_reservoirs', label: 'Storage & Multi-Purpose', description: 'Strategic reservoir & irrigation dams.', color: '#6366F1' },
      { id: 'dam_barriers', parentLayerId: 'dams_reservoirs', label: 'Storm & Coastal Barriers', description: 'Surge barriers protecting coastal basins.', color: '#A5B4FC' },
    ],
  },
  {
    id: 'facilities',
    label: 'Industrial & Tech Sites',
    group: 'Infrastructure & Water',
    description: 'Semiconductor fabs, aerospace & mega-logistics hubs.',
    subLayers: [
      { id: 'fac_semis', parentLayerId: 'facilities', label: 'Semiconductor Fabs & Tools', description: 'Leading-edge wafer fabs & lithography HQs.', color: '#E879F9' },
      { id: 'fac_aero', parentLayerId: 'facilities', label: 'Aerospace Assembly Plants', description: 'Major civil & dual-use aircraft final assembly.', color: '#C084FC' },
      { id: 'fac_mfg_logistics', parentLayerId: 'facilities', label: 'Tech, EV & Logistics Belts', description: 'Global manufacturing clusters & free zones.', color: '#F0ABFC' },
    ],
  },
];

/* ============================================================================
 * 1. RIVERS & STRATEGIC CANALS (32 waterways)
 * ========================================================================== */

export const GLOBAL_STRATEGIC_RIVERS: StrategicRiver[] = [
  {
    id: 'river-rhine', name: 'Rhine River (Rhein)', kind: 'river', basin: 'North Sea Basin', lengthKm: 1230,
    countries: ['Switzerland', 'Germany', 'France', 'Netherlands'],
    path: [
      { lat: 46.63, lng: 8.67 }, { lat: 47.56, lng: 7.59 }, { lat: 48.58, lng: 7.75 }, { lat: 49.48, lng: 8.46 },
      { lat: 50.13, lng: 8.27 }, { lat: 50.94, lng: 6.96 }, { lat: 51.43, lng: 6.76 }, { lat: 51.92, lng: 4.48 },
    ],
    significance: 'Europe’s primary inland industrial freight waterway, connecting Rotterdam to the Ruhr and Switzerland.',
    source: 'CCNR & HydroRIVERS',
  },
  {
    id: 'river-danube', name: 'Danube River (Donau)', kind: 'river', basin: 'Black Sea Basin', lengthKm: 2850,
    countries: ['Germany', 'Austria', 'Slovakia', 'Hungary', 'Croatia', 'Serbia', 'Romania', 'Bulgaria', 'Moldova', 'Ukraine'],
    path: [
      { lat: 48.06, lng: 8.53 }, { lat: 48.99, lng: 12.10 }, { lat: 48.21, lng: 16.37 }, { lat: 47.50, lng: 19.04 },
      { lat: 44.82, lng: 20.46 }, { lat: 44.67, lng: 22.56 }, { lat: 43.85, lng: 25.97 }, { lat: 45.16, lng: 29.65 },
    ],
    significance: 'Central and Southeastern Europe’s key waterway connecting 10 nations to the Black Sea.',
    source: 'ICPDR',
  },
  {
    id: 'river-seine', name: 'Seine River', kind: 'river', basin: 'English Channel Basin', lengthKm: 777,
    countries: ['France'],
    path: [{ lat: 47.49, lng: 4.72 }, { lat: 48.30, lng: 3.00 }, { lat: 48.86, lng: 2.35 }, { lat: 49.44, lng: 1.09 }, { lat: 49.49, lng: 0.11 }],
    significance: 'Links Greater Paris inland freight ports to the deep-water terminal of Le Havre.',
    source: 'Voies Navigables de France (VNF)',
  },
  {
    id: 'river-elbe', name: 'Elbe River', kind: 'river', basin: 'North Sea Basin', lengthKm: 1094,
    countries: ['Czechia', 'Germany'],
    path: [{ lat: 50.77, lng: 15.55 }, { lat: 50.10, lng: 14.42 }, { lat: 51.05, lng: 13.74 }, { lat: 52.13, lng: 11.63 }, { lat: 53.55, lng: 9.99 }, { lat: 53.86, lng: 8.70 }],
    significance: 'Major Central European corridor feeding the Port of Hamburg.',
    source: 'WSV Germany & ICPER',
  },
  {
    id: 'river-volga', name: 'Volga River', kind: 'river', basin: 'Caspian Basin', lengthKm: 3530,
    countries: ['Russia'],
    path: [{ lat: 57.25, lng: 32.47 }, { lat: 56.86, lng: 35.92 }, { lat: 57.63, lng: 39.87 }, { lat: 56.33, lng: 44.00 }, { lat: 55.79, lng: 49.11 }, { lat: 53.20, lng: 50.15 }, { lat: 48.70, lng: 44.51 }, { lat: 46.35, lng: 48.03 }],
    significance: 'Europe’s longest river, backbone of Russia’s Unified Deep Water System to the Caspian.',
    source: 'Rosvodresursy / HydroSHEDS',
  },
  {
    id: 'river-mississippi', name: 'Mississippi – Missouri River System', kind: 'river', basin: 'Gulf of Mexico Basin', lengthKm: 3770,
    countries: ['United States'],
    path: [
      { lat: 47.23, lng: -95.21 }, { lat: 44.98, lng: -93.26 }, { lat: 41.52, lng: -90.58 }, { lat: 38.63, lng: -90.19 },
      { lat: 35.15, lng: -90.05 }, { lat: 32.35, lng: -90.88 }, { lat: 29.95, lng: -90.07 }, { lat: 29.15, lng: -89.25 },
    ],
    significance: 'Primary agricultural and bulk commodity artery carrying >500M tons annually to export ports.',
    source: 'USACE Navigation Data',
  },
  {
    id: 'river-colorado', name: 'Colorado River', kind: 'river', basin: 'Gulf of California Basin', lengthKm: 2330,
    countries: ['United States', 'Mexico'],
    path: [{ lat: 40.47, lng: -105.83 }, { lat: 39.06, lng: -108.55 }, { lat: 36.90, lng: -111.48 }, { lat: 36.02, lng: -114.74 }, { lat: 32.72, lng: -114.62 }, { lat: 31.82, lng: -114.80 }],
    significance: 'Critical water and hydropower artery supplying 40 million people in the US Southwest and Mexico.',
    source: 'US Bureau of Reclamation',
  },
  {
    id: 'river-columbia', name: 'Columbia River', kind: 'river', basin: 'Pacific Basin', lengthKm: 2000,
    countries: ['Canada', 'United States'],
    path: [{ lat: 50.22, lng: -115.85 }, { lat: 51.00, lng: -118.19 }, { lat: 47.96, lng: -118.98 }, { lat: 46.21, lng: -119.12 }, { lat: 45.62, lng: -122.68 }, { lat: 46.24, lng: -124.04 }],
    significance: 'Largest river by volume entering the Pacific from North America; dense hydro generation.',
    source: 'USACE Northwestern Division',
  },
  {
    id: 'river-amazon', name: 'Amazon River', kind: 'river', basin: 'Atlantic Basin', lengthKm: 6400,
    countries: ['Peru', 'Colombia', 'Brazil'],
    path: [{ lat: -15.51, lng: -71.76 }, { lat: -3.75, lng: -73.25 }, { lat: -4.21, lng: -69.94 }, { lat: -3.12, lng: -60.02 }, { lat: -2.44, lng: -54.71 }, { lat: -1.45, lng: -48.50 }],
    significance: 'World’s largest river by discharge (~20% of global river discharge to oceans).',
    source: 'ANA Brazil Open GeoData',
  },
  {
    id: 'river-orinoco', name: 'Orinoco River', kind: 'river', basin: 'Atlantic Basin', lengthKm: 2140,
    countries: ['Venezuela', 'Colombia'],
    path: [{ lat: 2.32, lng: -63.36 }, { lat: 3.17, lng: -66.55 }, { lat: 6.19, lng: -67.49 }, { lat: 8.12, lng: -63.55 }, { lat: 8.35, lng: -62.72 }, { lat: 8.92, lng: -60.75 }],
    significance: 'Major northern South American basin bordering the Orinoco heavy-oil belt.',
    source: 'HydroRIVERS South America',
  },
  {
    id: 'river-parana', name: 'Paraná – Río de la Plata', kind: 'river', basin: 'South Atlantic Basin', lengthKm: 4880,
    countries: ['Brazil', 'Paraguay', 'Argentina', 'Uruguay'],
    path: [{ lat: -20.09, lng: -51.00 }, { lat: -25.41, lng: -54.59 }, { lat: -27.47, lng: -58.83 }, { lat: -32.95, lng: -60.64 }, { lat: -34.60, lng: -58.38 }, { lat: -35.20, lng: -56.15 }],
    significance: 'Primary grain export waterway (Hidrovía) for Argentina, Paraguay, and southern Brazil.',
    source: 'Comisión Administradora del Río de la Plata',
  },
  {
    id: 'river-nile', name: 'Nile River (White & Blue Nile)', kind: 'river', basin: 'Mediterranean Basin', lengthKm: 6650,
    countries: ['Uganda', 'South Sudan', 'Sudan', 'Ethiopia', 'Egypt'],
    path: [
      { lat: 0.42, lng: 33.20 }, { lat: 4.85, lng: 31.58 }, { lat: 11.60, lng: 37.38 }, { lat: 15.61, lng: 32.53 },
      { lat: 19.53, lng: 33.32 }, { lat: 23.97, lng: 32.88 }, { lat: 30.04, lng: 31.24 }, { lat: 31.42, lng: 30.42 },
    ],
    significance: 'Primary freshwater and agricultural lifeline for >250M people; central to GERD governance.',
    source: 'Nile Basin Initiative (NBI)',
  },
  {
    id: 'river-congo', name: 'Congo River', kind: 'river', basin: 'South Atlantic Basin', lengthKm: 4700,
    countries: ['DR Congo', 'Republic of the Congo', 'Angola', 'Zambia'],
    path: [{ lat: -9.50, lng: 25.50 }, { lat: -2.93, lng: 25.92 }, { lat: 0.51, lng: 25.20 }, { lat: 1.50, lng: 21.50 }, { lat: -4.32, lng: 15.30 }, { lat: -6.08, lng: 12.35 }],
    significance: 'World’s deepest river and second-largest by discharge; immense untapped hydro potential.',
    source: 'CICOS Congo Basin',
  },
  {
    id: 'river-zambezi', name: 'Zambezi River', kind: 'river', basin: 'Indian Ocean Basin', lengthKm: 2574,
    countries: ['Zambia', 'Angola', 'Namibia', 'Botswana', 'Zimbabwe', 'Mozambique'],
    path: [{ lat: -11.37, lng: 24.31 }, { lat: -17.92, lng: 25.86 }, { lat: -16.52, lng: 28.76 }, { lat: -15.60, lng: 32.71 }, { lat: -16.16, lng: 33.59 }, { lat: -18.85, lng: 36.25 }],
    significance: 'Southern Africa’s largest Indian Ocean river; powers Kariba and Cahora Bassa dams.',
    source: 'ZAMCOM',
  },
  {
    id: 'river-tigris-euphrates', name: 'Tigris – Euphrates System', kind: 'river', basin: 'Persian Gulf Basin', lengthKm: 2800,
    countries: ['Turkey', 'Syria', 'Iraq', 'Iran'],
    path: [{ lat: 39.20, lng: 39.00 }, { lat: 37.45, lng: 38.30 }, { lat: 35.95, lng: 39.02 }, { lat: 34.47, lng: 40.92 }, { lat: 33.31, lng: 44.36 }, { lat: 30.50, lng: 47.82 }, { lat: 29.93, lng: 48.56 }],
    significance: 'Fertile Crescent transboundary basin critical to Iraq, Syria, and Turkey water security.',
    source: 'FAO AQUASTAT / HydroSHEDS',
  },
  {
    id: 'river-indus', name: 'Indus River', kind: 'river', basin: 'Arabian Sea Basin', lengthKm: 3180,
    countries: ['China', 'India', 'Pakistan'],
    path: [
      { lat: 31.42, lng: 81.65 }, { lat: 34.15, lng: 77.58 }, { lat: 35.30, lng: 75.63 }, { lat: 34.09, lng: 72.70 },
      { lat: 31.86, lng: 70.90 }, { lat: 28.42, lng: 70.30 }, { lat: 25.39, lng: 68.37 }, { lat: 23.95, lng: 67.45 },
    ],
    significance: 'Pakistan’s primary agricultural lifeline, regulated under the 1960 Indus Waters Treaty.',
    source: 'IRSA & HydroSHEDS',
  },
  {
    id: 'river-ganges-brahmaputra', name: 'Ganges – Brahmaputra River Basin', kind: 'river', basin: 'Bay of Bengal Basin', lengthKm: 2525,
    countries: ['India', 'China', 'Nepal', 'Bangladesh'],
    path: [
      { lat: 30.99, lng: 78.94 }, { lat: 29.94, lng: 78.16 }, { lat: 26.45, lng: 80.33 }, { lat: 25.43, lng: 81.84 },
      { lat: 25.61, lng: 85.14 }, { lat: 24.80, lng: 87.93 }, { lat: 23.75, lng: 90.38 }, { lat: 22.18, lng: 91.80 },
    ],
    significance: 'Densely populated fertile basin supporting 600M+ people.',
    source: 'NMCG & Survey of India',
  },
  {
    id: 'river-godavari', name: 'Godavari River', kind: 'river', basin: 'Bay of Bengal Basin', lengthKm: 1465,
    countries: ['India'],
    path: [{ lat: 19.93, lng: 73.53 }, { lat: 19.16, lng: 77.31 }, { lat: 18.75, lng: 79.45 }, { lat: 17.66, lng: 80.90 }, { lat: 17.00, lng: 81.78 }, { lat: 16.73, lng: 82.34 }],
    significance: 'India’s second-longest river, central to Deccan irrigation and hydropower.',
    source: 'Central Water Commission (CWC) India',
  },
  {
    id: 'river-krishna', name: 'Krishna River', kind: 'river', basin: 'Bay of Bengal Basin', lengthKm: 1400,
    countries: ['India'],
    path: [{ lat: 17.92, lng: 73.66 }, { lat: 16.20, lng: 75.88 }, { lat: 16.08, lng: 78.87 }, { lat: 16.57, lng: 79.31 }, { lat: 16.51, lng: 80.65 }, { lat: 15.72, lng: 80.95 }],
    significance: 'Key peninsular river feeding major southern Indian agricultural basins.',
    source: 'CWC India',
  },
  {
    id: 'river-irrawaddy', name: 'Irrawaddy River (Ayeyarwady)', kind: 'river', basin: 'Andaman Sea Basin', lengthKm: 2170,
    countries: ['Myanmar'],
    path: [{ lat: 25.71, lng: 97.50 }, { lat: 24.25, lng: 97.23 }, { lat: 21.96, lng: 96.08 }, { lat: 18.82, lng: 95.22 }, { lat: 16.80, lng: 96.15 }, { lat: 15.85, lng: 95.18 }],
    significance: 'Myanmar’s principal commercial north–south waterway and rice delta.',
    source: 'HydroRIVERS Southeast Asia',
  },
  {
    id: 'river-mekong', name: 'Mekong River (Lancang)', kind: 'river', basin: 'South China Sea Basin', lengthKm: 4350,
    countries: ['China', 'Myanmar', 'Laos', 'Thailand', 'Cambodia', 'Vietnam'],
    path: [
      { lat: 33.71, lng: 94.69 }, { lat: 21.84, lng: 101.27 }, { lat: 20.36, lng: 100.08 }, { lat: 17.97, lng: 102.61 },
      { lat: 15.12, lng: 105.79 }, { lat: 11.56, lng: 104.92 }, { lat: 9.68, lng: 106.35 },
    ],
    significance: 'Critical agricultural, fishery, and hydropower corridor traversing 6 Southeast Asian nations.',
    source: 'Mekong River Commission (MRC)',
  },
  {
    id: 'river-yangtze', name: 'Yangtze River (Chang Jiang)', kind: 'river', basin: 'East China Sea Basin', lengthKm: 6300,
    countries: ['China'],
    path: [
      { lat: 33.45, lng: 91.18 }, { lat: 28.76, lng: 104.62 }, { lat: 29.56, lng: 106.55 }, { lat: 30.83, lng: 111.00 },
      { lat: 30.58, lng: 114.27 }, { lat: 32.06, lng: 118.79 }, { lat: 31.35, lng: 121.58 },
    ],
    significance: 'World’s busiest inland navigation waterway generating >40% of China’s GDP.',
    source: 'Yangtze River Water Resources Commission',
  },
  {
    id: 'river-amur', name: 'Amur River (Heilongjiang)', kind: 'river', basin: 'Sea of Okhotsk Basin', lengthKm: 2824,
    countries: ['Russia', 'China'],
    path: [{ lat: 53.33, lng: 121.48 }, { lat: 50.28, lng: 127.53 }, { lat: 47.75, lng: 130.90 }, { lat: 48.48, lng: 135.07 }, { lat: 50.55, lng: 137.02 }, { lat: 53.15, lng: 140.73 }],
    significance: 'Strategic 1,800 km natural border between Russia and northeastern China.',
    source: 'HydroRIVERS Eurasia',
  },
  {
    id: 'river-ob', name: 'Ob – Irtysh River', kind: 'river', basin: 'Arctic Ocean Basin', lengthKm: 5410,
    countries: ['China', 'Kazakhstan', 'Russia'],
    path: [{ lat: 52.43, lng: 85.00 }, { lat: 55.01, lng: 82.93 }, { lat: 58.65, lng: 82.92 }, { lat: 61.00, lng: 69.03 }, { lat: 64.93, lng: 65.06 }, { lat: 66.53, lng: 66.61 }],
    significance: 'Major Western Siberian energy-basin river draining into the Kara Sea.',
    source: 'ArcticGRO / HydroSHEDS',
  },
  {
    id: 'river-yenisei', name: 'Yenisei River', kind: 'river', basin: 'Arctic Ocean Basin', lengthKm: 5539,
    countries: ['Mongolia', 'Russia'],
    path: [{ lat: 51.72, lng: 94.45 }, { lat: 56.01, lng: 92.87 }, { lat: 58.45, lng: 92.18 }, { lat: 61.60, lng: 90.02 }, { lat: 65.79, lng: 87.96 }, { lat: 69.40, lng: 86.18 }],
    significance: 'Largest river flowing into the Arctic Ocean; hosts massive Siberian hydro stations.',
    source: 'ArcticGRO',
  },
  {
    id: 'river-lena', name: 'Lena River', kind: 'river', basin: 'Laptev Sea Basin', lengthKm: 4400,
    countries: ['Russia'],
    path: [{ lat: 53.85, lng: 108.05 }, { lat: 56.81, lng: 105.78 }, { lat: 60.48, lng: 120.43 }, { lat: 62.03, lng: 129.73 }, { lat: 66.77, lng: 123.38 }, { lat: 72.37, lng: 126.75 }],
    significance: 'Eastern Siberia’s principal transport lifeline feeding the Northern Sea Route.',
    source: 'ArcticGRO',
  },
  {
    id: 'river-murray-darling', name: 'Murray – Darling River', kind: 'river', basin: 'Southern Ocean Basin', lengthKm: 3672,
    countries: ['Australia'],
    path: [{ lat: -36.80, lng: 148.19 }, { lat: -36.08, lng: 146.92 }, { lat: -35.34, lng: 143.55 }, { lat: -34.19, lng: 142.16 }, { lat: -34.17, lng: 140.75 }, { lat: -35.55, lng: 138.88 }],
    significance: 'Australia’s agricultural heartland generating ~40% of national farm output.',
    source: 'Murray–Darling Basin Authority (MDBA)',
  },
  // Strategic Navigable Canals
  {
    id: 'canal-panama', name: 'Panama Canal Transit Channel', kind: 'canal', basin: 'Inter-Oceanic Corridor', lengthKm: 82,
    countries: ['Panama'],
    path: [{ lat: 9.35, lng: -79.91 }, { lat: 9.27, lng: -79.92 }, { lat: 9.17, lng: -79.83 }, { lat: 9.07, lng: -79.68 }, { lat: 8.95, lng: -79.55 }],
    significance: 'Strategic inter-oceanic canal handling ~5% of global maritime commerce.',
    source: 'Panama Canal Authority (ACP)',
  },
  {
    id: 'canal-suez', name: 'Suez Canal Maritime Waterway', kind: 'canal', basin: 'Mediterranean – Red Sea', lengthKm: 193,
    countries: ['Egypt'],
    path: [{ lat: 31.26, lng: 32.31 }, { lat: 30.86, lng: 32.32 }, { lat: 30.58, lng: 32.33 }, { lat: 30.34, lng: 32.39 }, { lat: 29.96, lng: 32.56 }],
    significance: 'Handles ~12% of global trade and ~30% of container volume between Europe and Asia.',
    source: 'Suez Canal Authority (SCA)',
  },
  {
    id: 'canal-kiel', name: 'Kiel Canal (Nord-Ostsee-Kanal)', kind: 'canal', basin: 'North Sea – Baltic Sea', lengthKm: 98,
    countries: ['Germany'],
    path: [{ lat: 53.89, lng: 9.13 }, { lat: 54.15, lng: 9.35 }, { lat: 54.30, lng: 9.67 }, { lat: 54.36, lng: 10.15 }],
    significance: 'World’s busiest artificial seaway saving ~250 NM around Denmark’s Jutland peninsula.',
    source: 'WSV Germany',
  },
  {
    id: 'canal-corinth', name: 'Corinth Canal', kind: 'canal', basin: 'Ionian – Aegean Sea', lengthKm: 6.4,
    countries: ['Greece'],
    path: [{ lat: 37.95, lng: 22.96 }, { lat: 37.92, lng: 23.01 }],
    significance: 'Narrow rock-cut canal bypassing the Peloponnese peninsula.',
    source: 'Corinth Canal S.A.',
  },
  {
    id: 'canal-st-lawrence', name: 'St. Lawrence Seaway', kind: 'canal', basin: 'Great Lakes – Atlantic', lengthKm: 3700,
    countries: ['Canada', 'United States'],
    path: [{ lat: 43.65, lng: -79.38 }, { lat: 44.23, lng: -76.49 }, { lat: 45.50, lng: -73.57 }, { lat: 46.81, lng: -71.21 }, { lat: 49.50, lng: -67.00 }],
    significance: 'Deep-draft shipping route linking the North American Great Lakes to the Atlantic Ocean.',
    source: 'SLSMC & GLS',
  },
];

/* ============================================================================
 * 1B. MAJOR LAKES & INLAND SEAS (10 water bodies)
 * ========================================================================== */

export const GLOBAL_MAJOR_LAKES: StrategicLake[] = [
  { id: 'lake-caspian', name: 'Caspian Sea', kind: 'inland_sea', countries: ['Russia', 'Kazakhstan', 'Turkmenistan', 'Iran', 'Azerbaijan'], lat: 41.93, lng: 50.67, areaKm2: 371000, maxDepthM: 1025, significance: 'World’s largest inland water body; major hydrocarbon basin & INSTC corridor.', source: 'UNEP / HydroLAKES' },
  { id: 'lake-baikal', name: 'Lake Baikal', kind: 'lake', countries: ['Russia'], lat: 53.56, lng: 108.16, areaKm2: 31722, maxDepthM: 1642, significance: 'World’s deepest lake holding ~22% of unfrozen surface freshwater.', source: 'UNESCO / HydroLAKES' },
  { id: 'lake-superior', name: 'Lake Superior (Great Lakes)', kind: 'lake', countries: ['Canada', 'United States'], lat: 47.70, lng: -87.50, areaKm2: 82100, maxDepthM: 406, significance: 'Largest freshwater lake by surface area; anchors North American iron/grain shipping.', source: 'GLERL / NOAA' },
  { id: 'lake-victoria', name: 'Lake Victoria', kind: 'lake', countries: ['Uganda', 'Kenya', 'Tanzania'], lat: -1.00, lng: 33.00, areaKm2: 59947, maxDepthM: 84, significance: 'Africa’s largest lake and primary source of the White Nile.', source: 'NBI / HydroLAKES' },
  { id: 'lake-tanganyika', name: 'Lake Tanganyika', kind: 'lake', countries: ['Tanzania', 'DR Congo', 'Burundi', 'Zambia'], lat: -6.13, lng: 29.55, areaKm2: 32900, maxDepthM: 1470, significance: 'Second-deepest freshwater lake globally, vital Great Lakes transport link.', source: 'Lake Tanganyika Authority' },
  { id: 'lake-malawi', name: 'Lake Malawi (Nyasa)', kind: 'lake', countries: ['Malawi', 'Mozambique', 'Tanzania'], lat: -12.18, lng: 34.48, areaKm2: 29600, maxDepthM: 706, significance: 'Southern East African Rift lake critical to regional fisheries and Shire River hydro.', source: 'HydroLAKES' },
  { id: 'lake-aral', name: 'Aral Sea Basin', kind: 'inland_sea', countries: ['Kazakhstan', 'Uzbekistan'], lat: 45.00, lng: 59.95, areaKm2: 8300, maxDepthM: 42, significance: 'Historic endorheic basin now a benchmark for water-diversion desiccation.', source: 'USGS Landsat Archive' },
  { id: 'lake-titicaca', name: 'Lake Titicaca', kind: 'lake', countries: ['Peru', 'Bolivia'], lat: -15.84, lng: -69.34, areaKm2: 8372, maxDepthM: 281, significance: 'Highest navigable large lake in the world (3,812 m elevation).', source: 'HydroLAKES' },
  { id: 'lake-dead', name: 'Dead Sea', kind: 'inland_sea', countries: ['Jordan', 'Israel', 'Palestine'], lat: 31.56, lng: 35.47, areaKm2: 605, maxDepthM: 304, significance: 'Lowest land elevation hypersaline lake (~438 m below sea level).', source: 'Jordan Valley Authority' },
  { id: 'lake-chad', name: 'Lake Chad', kind: 'lake', countries: ['Chad', 'Cameroon', 'Niger', 'Nigeria'], lat: 13.00, lng: 14.20, areaKm2: 1500, maxDepthM: 11, significance: 'Crucial Sahel freshwater resource facing extreme climate and demographic stress.', source: 'LCBC' },
];

/* ============================================================================
 * 2. AIRPORTS & RUNWAYS (57 real airports worldwide)
 * ========================================================================== */

export const GLOBAL_STRATEGIC_AIRPORTS: StrategicAirport[] = [
  // Europe
  { id: 'apt-eham', icao: 'EHAM', iata: 'AMS', name: 'Amsterdam Airport Schiphol', city: 'Amsterdam', country: 'Netherlands', lat: 52.3105, lng: 4.7683, elevationFt: -11, runwayCount: 6, type: 'Major International', source: 'Eurocontrol' },
  { id: 'apt-egll', icao: 'EGLL', iata: 'LHR', name: 'London Heathrow Airport', city: 'London', country: 'United Kingdom', lat: 51.4700, lng: -0.4543, elevationFt: 83, runwayCount: 2, type: 'Major International', source: 'UK NATS' },
  { id: 'apt-lfpg', icao: 'LFPG', iata: 'CDG', name: 'Paris Charles de Gaulle Airport', city: 'Paris', country: 'France', lat: 49.0097, lng: 2.5479, elevationFt: 392, runwayCount: 4, type: 'Major International', source: 'SIA France' },
  { id: 'apt-eddf', icao: 'EDDF', iata: 'FRA', name: 'Frankfurt am Main Airport', city: 'Frankfurt', country: 'Germany', lat: 50.0379, lng: 8.5622, elevationFt: 364, runwayCount: 4, type: 'Cargo Super-Hub', source: 'DFS Germany' },
  { id: 'apt-eddp', icao: 'EDDP', iata: 'LEJ', name: 'Leipzig/Halle Air Cargo Hub', city: 'Leipzig', country: 'Germany', lat: 51.4239, lng: 12.2364, elevationFt: 465, runwayCount: 2, type: 'Cargo Super-Hub', source: 'DFS Germany' },
  { id: 'apt-eblg', icao: 'EBLG', iata: 'LGG', name: 'Liège Cargo Airport', city: 'Liège', country: 'Belgium', lat: 50.6374, lng: 5.4432, elevationFt: 659, runwayCount: 2, type: 'Cargo Super-Hub', source: 'skeyes Belgium' },
  { id: 'apt-ellx', icao: 'ELLX', iata: 'LUX', name: 'Luxembourg Findel Cargo Hub', city: 'Luxembourg', country: 'Luxembourg', lat: 49.6266, lng: 6.2115, elevationFt: 1234, runwayCount: 1, type: 'Cargo Super-Hub', source: 'ANA Luxembourg' },
  { id: 'apt-lemd', icao: 'LEMD', iata: 'MAD', name: 'Adolfo Suárez Madrid–Barajas', city: 'Madrid', country: 'Spain', lat: 40.4983, lng: -3.5676, elevationFt: 2001, runwayCount: 4, type: 'Major International', source: 'ENAIRE Spain' },
  { id: 'apt-lirf', icao: 'LIRF', iata: 'FCO', name: 'Rome Leonardo da Vinci–Fiumicino', city: 'Rome', country: 'Italy', lat: 41.8003, lng: 12.2389, elevationFt: 15, runwayCount: 3, type: 'Major International', source: 'ENAV Italy' },
  { id: 'apt-eddm', icao: 'EDDM', iata: 'MUC', name: 'Munich Franz Josef Strauss Airport', city: 'Munich', country: 'Germany', lat: 48.3537, lng: 11.7860, elevationFt: 1487, runwayCount: 2, type: 'Major International', source: 'DFS Germany' },
  { id: 'apt-lszh', icao: 'LSZH', iata: 'ZRH', name: 'Zurich Kloten Airport', city: 'Zurich', country: 'Switzerland', lat: 47.4647, lng: 8.5492, elevationFt: 1416, runwayCount: 3, type: 'Major International', source: 'Skyguide' },
  { id: 'apt-ltfm', icao: 'LTFM', iata: 'IST', name: 'Istanbul Airport', city: 'Istanbul', country: 'Turkey', lat: 41.2753, lng: 28.7519, elevationFt: 325, runwayCount: 5, type: 'Major International', source: 'DHMI Turkey' },
  { id: 'apt-uuee', icao: 'UUEE', iata: 'SVO', name: 'Sheremetyevo International Airport', city: 'Moscow', country: 'Russia', lat: 55.9726, lng: 37.4146, elevationFt: 623, runwayCount: 3, type: 'Major International', source: 'State ATM Russia' },
  { id: 'apt-efhk', icao: 'EFHK', iata: 'HEL', name: 'Helsinki-Vantaa Airport', city: 'Helsinki', country: 'Finland', lat: 60.3172, lng: 24.9633, elevationFt: 179, runwayCount: 3, type: 'Strategic Gateway', source: 'Fintraffic' },
  { id: 'apt-bikf', icao: 'BIKF', iata: 'KEF', name: 'Keflavík International Airport', city: 'Reykjavík', country: 'Iceland', lat: 63.9850, lng: -22.6056, elevationFt: 171, runwayCount: 2, type: 'Strategic Gateway', source: 'ISAVIA Iceland' },
  { id: 'apt-lpla', icao: 'LPLA', iata: 'TER', name: 'Lajes Airport (Azores Gateway)', city: 'Terceira', country: 'Portugal', lat: 38.7618, lng: -27.0908, elevationFt: 180, runwayCount: 1, type: 'Strategic Gateway', source: 'NAV Portugal' },
  { id: 'apt-lgav', icao: 'LGAV', iata: 'ATH', name: 'Athens International Airport', city: 'Athens', country: 'Greece', lat: 37.9364, lng: 23.9445, elevationFt: 308, runwayCount: 2, type: 'Major International', source: 'HCAA Greece' },
  { id: 'apt-epwa', icao: 'EPWA', iata: 'WAW', name: 'Warsaw Chopin Airport', city: 'Warsaw', country: 'Poland', lat: 52.1657, lng: 20.9671, elevationFt: 362, runwayCount: 2, type: 'Major International', source: 'PANSA Poland' },
  // Middle East & Africa
  { id: 'apt-omdb', icao: 'OMDB', iata: 'DXB', name: 'Dubai International Airport', city: 'Dubai', country: 'United Arab Emirates', lat: 25.2532, lng: 55.3657, elevationFt: 62, runwayCount: 2, type: 'Major International', source: 'GCAA UAE' },
  { id: 'apt-omdw', icao: 'OMDW', iata: 'DWC', name: 'Al Maktoum World Central Cargo', city: 'Dubai', country: 'United Arab Emirates', lat: 24.8964, lng: 55.1614, elevationFt: 114, runwayCount: 1, type: 'Cargo Super-Hub', source: 'GCAA UAE' },
  { id: 'apt-othh', icao: 'OTHH', iata: 'DOH', name: 'Hamad International Airport', city: 'Doha', country: 'Qatar', lat: 25.2731, lng: 51.6081, elevationFt: 13, runwayCount: 2, type: 'Major International', source: 'QCAA Qatar' },
  { id: 'apt-oerk', icao: 'OERK', iata: 'RUH', name: 'King Khalid International Airport', city: 'Riyadh', country: 'Saudi Arabia', lat: 24.9576, lng: 46.6988, elevationFt: 2049, runwayCount: 2, type: 'Major International', source: 'GACA Saudi Arabia' },
  { id: 'apt-oejn', icao: 'OEJN', iata: 'JED', name: 'King Abdulaziz International', city: 'Jeddah', country: 'Saudi Arabia', lat: 21.6796, lng: 39.1565, elevationFt: 48, runwayCount: 3, type: 'Major International', source: 'GACA Saudi Arabia' },
  { id: 'apt-heca', icao: 'HECA', iata: 'CAI', name: 'Cairo International Airport', city: 'Cairo', country: 'Egypt', lat: 30.1219, lng: 31.4056, elevationFt: 382, runwayCount: 3, type: 'Major International', source: 'ECAA Egypt' },
  { id: 'apt-haab', icao: 'HAAB', iata: 'ADD', name: 'Addis Ababa Bole International', city: 'Addis Ababa', country: 'Ethiopia', lat: 8.9779, lng: 38.7993, elevationFt: 7625, runwayCount: 2, type: 'Major International', source: 'ECAA Ethiopia' },
  { id: 'apt-hdam', icao: 'HDAM', iata: 'JIB', name: 'Djibouti–Ambouli International', city: 'Djibouti', country: 'Djibouti', lat: 11.5473, lng: 43.1595, elevationFt: 49, runwayCount: 1, type: 'Strategic Gateway', source: 'Djibouti Civil Aviation' },
  { id: 'apt-hknw', icao: 'HKJK', iata: 'NBO', name: 'Jomo Kenyatta International', city: 'Nairobi', country: 'Kenya', lat: -1.3192, lng: 36.9278, elevationFt: 5330, runwayCount: 1, type: 'Major International', source: 'KCAA Kenya' },
  { id: 'apt-dnmm', icao: 'DNMM', iata: 'LOS', name: 'Murtala Muhammed International', city: 'Lagos', country: 'Nigeria', lat: 6.5774, lng: 3.3212, elevationFt: 135, runwayCount: 2, type: 'Major International', source: 'NAMA Nigeria' },
  { id: 'apt-gmmn', icao: 'GMMN', iata: 'CMN', name: 'Mohammed V International', city: 'Casablanca', country: 'Morocco', lat: 33.3675, lng: -7.5900, elevationFt: 656, runwayCount: 2, type: 'Major International', source: 'ONDA Morocco' },
  { id: 'apt-faor', icao: 'FAOR', iata: 'JNB', name: 'O.R. Tambo International Airport', city: 'Johannesburg', country: 'South Africa', lat: -26.1367, lng: 28.2411, elevationFt: 5558, runwayCount: 2, type: 'Major International', source: 'ATNS South Africa' },
  { id: 'apt-fsia', icao: 'FSIA', iata: 'SEZ', name: 'Seychelles International Airport', city: 'Victoria, Mahé', country: 'Seychelles', lat: -4.6743, lng: 55.5218, elevationFt: 10, runwayCount: 1, type: 'Strategic Gateway', source: 'SCAA Seychelles' },
  // Asia & Oceania
  { id: 'apt-wsss', icao: 'WSSS', iata: 'SIN', name: 'Singapore Changi Airport', city: 'Singapore', country: 'Singapore', lat: 1.3644, lng: 103.9915, elevationFt: 22, runwayCount: 3, type: 'Cargo Super-Hub', source: 'CAAS Singapore' },
  { id: 'apt-wmkk', icao: 'WMKK', iata: 'KUL', name: 'Kuala Lumpur International', city: 'Kuala Lumpur', country: 'Malaysia', lat: 2.7456, lng: 101.7099, elevationFt: 69, runwayCount: 3, type: 'Major International', source: 'CAAM Malaysia' },
  { id: 'apt-vtbs', icao: 'VTBS', iata: 'BKK', name: 'Suvarnabhumi Airport', city: 'Bangkok', country: 'Thailand', lat: 13.6900, lng: 100.7501, elevationFt: 5, runwayCount: 3, type: 'Major International', source: 'AEROTHAI' },
  { id: 'apt-zbaa', icao: 'ZBAA', iata: 'PEK', name: 'Beijing Capital International', city: 'Beijing', country: 'China', lat: 40.0799, lng: 116.6031, elevationFt: 116, runwayCount: 3, type: 'Major International', source: 'CAAC China' },
  { id: 'apt-zbad', icao: 'ZBAD', iata: 'PKX', name: 'Beijing Daxing International', city: 'Beijing', country: 'China', lat: 39.5098, lng: 116.4105, elevationFt: 98, runwayCount: 4, type: 'Major International', source: 'CAAC China' },
  { id: 'apt-zspd', icao: 'ZSPD', iata: 'PVG', name: 'Shanghai Pudong International', city: 'Shanghai', country: 'China', lat: 31.1443, lng: 121.8083, elevationFt: 13, runwayCount: 4, type: 'Cargo Super-Hub', source: 'CAAC China' },
  { id: 'apt-vhhh', icao: 'VHHH', iata: 'HKG', name: 'Hong Kong International Airport', city: 'Hong Kong', country: 'Hong Kong', lat: 22.3080, lng: 113.9185, elevationFt: 28, runwayCount: 3, type: 'Cargo Super-Hub', source: 'CAD Hong Kong' },
  { id: 'apt-rjtt', icao: 'RJTT', iata: 'HND', name: 'Tokyo Haneda International', city: 'Tokyo', country: 'Japan', lat: 35.5494, lng: 139.7798, elevationFt: 35, runwayCount: 4, type: 'Major International', source: 'JCAB Japan' },
  { id: 'apt-rjaa', icao: 'RJAA', iata: 'NRT', name: 'Narita International Airport', city: 'Tokyo', country: 'Japan', lat: 35.7720, lng: 140.3929, elevationFt: 141, runwayCount: 2, type: 'Cargo Super-Hub', source: 'JCAB Japan' },
  { id: 'apt-rksi', icao: 'RKSI', iata: 'ICN', name: 'Incheon International Airport', city: 'Seoul', country: 'South Korea', lat: 37.4602, lng: 126.4407, elevationFt: 23, runwayCount: 4, type: 'Cargo Super-Hub', source: 'MOLIT South Korea' },
  { id: 'apt-rctp', icao: 'RCTP', iata: 'TPE', name: 'Taiwan Taoyuan International', city: 'Taipei', country: 'Taiwan', lat: 25.0777, lng: 121.2328, elevationFt: 106, runwayCount: 2, type: 'Cargo Super-Hub', source: 'CAA Taiwan' },
  { id: 'apt-vidp', icao: 'VIDP', iata: 'DEL', name: 'Indira Gandhi International', city: 'New Delhi', country: 'India', lat: 28.5562, lng: 77.1000, elevationFt: 777, runwayCount: 4, type: 'Major International', source: 'AAI India' },
  { id: 'apt-vabb', icao: 'VABB', iata: 'BOM', name: 'Chhatrapati Shivaji Maharaj Intl', city: 'Mumbai', country: 'India', lat: 19.0896, lng: 72.8656, elevationFt: 37, runwayCount: 2, type: 'Major International', source: 'AAI India' },
  { id: 'apt-vobl', icao: 'VOBL', iata: 'BLR', name: 'Kempegowda International', city: 'Bengaluru', country: 'India', lat: 13.1986, lng: 77.7066, elevationFt: 3000, runwayCount: 2, type: 'Major International', source: 'AAI India' },
  { id: 'apt-vecc', icao: 'VECC', iata: 'CCU', name: 'Netaji Subhash Chandra Bose Intl', city: 'Kolkata', country: 'India', lat: 22.6520, lng: 88.4463, elevationFt: 16, runwayCount: 2, type: 'Major International', source: 'AAI India' },
  { id: 'apt-vomm', icao: 'VOMM', iata: 'MAA', name: 'Chennai International Airport', city: 'Chennai', country: 'India', lat: 12.9941, lng: 80.1709, elevationFt: 52, runwayCount: 2, type: 'Major International', source: 'AAI India' },
  { id: 'apt-vilh', icao: 'VILH', iata: 'IXL', name: 'Kushok Bakula Rimpochee (Leh)', city: 'Leh, Ladakh', country: 'India', lat: 34.1359, lng: 77.5465, elevationFt: 10682, runwayCount: 1, type: 'Strategic Gateway', source: 'AAI India' },
  { id: 'apt-vqpr', icao: 'VQPR', iata: 'PBH', name: 'Paro International Airport', city: 'Paro', country: 'Bhutan', lat: 27.4032, lng: 89.4246, elevationFt: 7332, runwayCount: 1, type: 'Strategic Gateway', source: 'DoAT Bhutan' },
  { id: 'apt-wiii', icao: 'WIII', iata: 'CGK', name: 'Soekarno–Hatta International', city: 'Jakarta', country: 'Indonesia', lat: -6.1256, lng: 106.6559, elevationFt: 34, runwayCount: 3, type: 'Major International', source: 'AirNav Indonesia' },
  { id: 'apt-rpll', icao: 'RPLL', iata: 'MNL', name: 'Ninoy Aquino International', city: 'Manila', country: 'Philippines', lat: 14.5086, lng: 121.0198, elevationFt: 75, runwayCount: 2, type: 'Major International', source: 'CAAP Philippines' },
  { id: 'apt-yssy', icao: 'YSSY', iata: 'SYD', name: 'Sydney Kingsford Smith Airport', city: 'Sydney', country: 'Australia', lat: -33.9399, lng: 151.1753, elevationFt: 21, runwayCount: 3, type: 'Major International', source: 'Airservices Australia' },
  { id: 'apt-ypdn', icao: 'YPDN', iata: 'DRW', name: 'Darwin International Airport', city: 'Darwin', country: 'Australia', lat: -12.4147, lng: 130.8767, elevationFt: 103, runwayCount: 2, type: 'Strategic Gateway', source: 'Airservices Australia' },
  { id: 'apt-pgum', icao: 'PGUM', iata: 'GUM', name: 'Antonio B. Won Pat (Guam)', city: 'Tamuning', country: 'Guam (US)', lat: 13.4835, lng: 144.7960, elevationFt: 298, runwayCount: 2, type: 'Strategic Gateway', source: 'FAA USA' },
  // Americas
  { id: 'apt-panc', icao: 'PANC', iata: 'ANC', name: 'Ted Stevens Anchorage Cargo Hub', city: 'Anchorage', country: 'United States', lat: 61.1743, lng: -149.9962, elevationFt: 152, runwayCount: 3, type: 'Cargo Super-Hub', source: 'FAA USA' },
  { id: 'apt-kjfk', icao: 'KJFK', iata: 'JFK', name: 'John F. Kennedy International', city: 'New York', country: 'United States', lat: 40.6413, lng: -73.7781, elevationFt: 13, runwayCount: 4, type: 'Major International', source: 'FAA USA' },
  { id: 'apt-kmem', icao: 'KMEM', iata: 'MEM', name: 'Memphis International (FedEx Hub)', city: 'Memphis', country: 'United States', lat: 35.0424, lng: -89.9767, elevationFt: 341, runwayCount: 4, type: 'Cargo Super-Hub', source: 'FAA USA' },
  { id: 'apt-ksdf', icao: 'KSDF', iata: 'SDF', name: 'Louisville Muhammad Ali (UPS Hub)', city: 'Louisville', country: 'United States', lat: 38.1744, lng: -85.7360, elevationFt: 501, runwayCount: 3, type: 'Cargo Super-Hub', source: 'FAA USA' },
  { id: 'apt-klax', icao: 'KLAX', iata: 'LAX', name: 'Los Angeles International', city: 'Los Angeles', country: 'United States', lat: 33.9416, lng: -118.4085, elevationFt: 128, runwayCount: 4, type: 'Major International', source: 'FAA USA' },
  { id: 'apt-kord', icao: 'KORD', iata: 'ORD', name: 'Chicago O’Hare International', city: 'Chicago', country: 'United States', lat: 41.9742, lng: -87.9073, elevationFt: 672, runwayCount: 8, type: 'Major International', source: 'FAA USA' },
  { id: 'apt-kdfw', icao: 'KDFW', iata: 'DFW', name: 'Dallas/Fort Worth International', city: 'Dallas', country: 'United States', lat: 32.8998, lng: -97.0403, elevationFt: 607, runwayCount: 7, type: 'Major International', source: 'FAA USA' },
  { id: 'apt-katl', icao: 'KATL', iata: 'ATL', name: 'Hartsfield–Jackson Atlanta Intl', city: 'Atlanta', country: 'United States', lat: 33.6407, lng: -84.4277, elevationFt: 1026, runwayCount: 5, type: 'Major International', source: 'FAA USA' },
  { id: 'apt-kmia', icao: 'KMIA', iata: 'MIA', name: 'Miami International Cargo Hub', city: 'Miami', country: 'United States', lat: 25.7959, lng: -80.2870, elevationFt: 8, runwayCount: 4, type: 'Cargo Super-Hub', source: 'FAA USA' },
  { id: 'apt-cyyz', icao: 'CYYZ', iata: 'YYZ', name: 'Toronto Pearson International', city: 'Toronto', country: 'Canada', lat: 43.6777, lng: -79.6248, elevationFt: 569, runwayCount: 5, type: 'Major International', source: 'NAV CANADA' },
  { id: 'apt-mmmx', icao: 'MMMX', iata: 'MEX', name: 'Mexico City International', city: 'Mexico City', country: 'Mexico', lat: 19.4363, lng: -99.0721, elevationFt: 7316, runwayCount: 2, type: 'Major International', source: 'SENEAM Mexico' },
  { id: 'apt-sbgr', icao: 'SBGR', iata: 'GRU', name: 'São Paulo/Guarulhos Intl', city: 'São Paulo', country: 'Brazil', lat: -23.4356, lng: -46.4731, elevationFt: 2459, runwayCount: 2, type: 'Major International', source: 'DECEA Brazil' },
  { id: 'apt-scel', icao: 'SCEL', iata: 'SCL', name: 'Santiago Arturo Merino Benítez', city: 'Santiago', country: 'Chile', lat: -33.3930, lng: -70.7858, elevationFt: 1555, runwayCount: 2, type: 'Major International', source: 'DGAC Chile' },
];

/* ============================================================================
 * 3. COMMERCIAL, LNG/BULK & CHOKEPOINT SEAPORTS (28 real ports)
 * ========================================================================== */

export const GLOBAL_STRATEGIC_SEAPORTS: StrategicSeaport[] = [
  { id: 'port-nlrtm', unlocode: 'NLRTM', name: 'Port of Rotterdam (Maasvlakte II)', city: 'Rotterdam', country: 'Netherlands', lat: 51.9542, lng: 4.0226, annualTeuMillions: 14.5, category: 'Container Super-Hub', source: 'Port of Rotterdam Authority' },
  { id: 'port-beanr', unlocode: 'BEANR', name: 'Port of Antwerp-Bruges', city: 'Antwerp', country: 'Belgium', lat: 51.2825, lng: 4.3167, annualTeuMillions: 12.5, category: 'Container Super-Hub', source: 'Port of Antwerp-Bruges' },
  { id: 'port-deham', unlocode: 'DEHAM', name: 'Port of Hamburg', city: 'Hamburg', country: 'Germany', lat: 53.5320, lng: 9.9650, annualTeuMillions: 8.3, category: 'Container Super-Hub', source: 'Hamburg Port Authority' },
  { id: 'port-gbfxt', unlocode: 'GBFXT', name: 'Port of Felixstowe', city: 'Felixstowe', country: 'United Kingdom', lat: 51.9539, lng: 1.3125, annualTeuMillions: 3.7, category: 'Container Super-Hub', source: 'Hutchison Ports UK' },
  { id: 'port-esvlc', unlocode: 'ESVLC', name: 'Port of Valencia', city: 'Valencia', country: 'Spain', lat: 39.4426, lng: -0.3175, annualTeuMillions: 5.0, category: 'Container Super-Hub', source: 'Valenciaport' },
  { id: 'port-grpir', unlocode: 'GRPIR', name: 'Port of Piraeus', city: 'Athens', country: 'Greece', lat: 37.9420, lng: 23.6280, annualTeuMillions: 5.1, category: 'Container Super-Hub', source: 'PPA S.A.' },
  { id: 'port-sgsin', unlocode: 'SGSIN', name: 'Port of Singapore (Tuas & Pasir Panjang)', city: 'Singapore', country: 'Singapore', lat: 1.2644, lng: 103.7850, annualTeuMillions: 39.0, category: 'Container Super-Hub', source: 'MPA Singapore' },
  { id: 'port-mytpp', unlocode: 'MYTPP', name: 'Port of Tanjung Pelepas', city: 'Johor', country: 'Malaysia', lat: 1.3622, lng: 103.5535, annualTeuMillions: 10.5, category: 'Container Super-Hub', source: 'PTP Malaysia' },
  { id: 'port-cnsha', unlocode: 'CNSHA', name: 'Port of Shanghai (Yangshan)', city: 'Shanghai', country: 'China', lat: 30.6278, lng: 122.0625, annualTeuMillions: 47.3, category: 'Container Super-Hub', source: 'SIPG' },
  { id: 'port-cnnbo', unlocode: 'CNNGB', name: 'Port of Ningbo-Zhoushan', city: 'Ningbo', country: 'China', lat: 29.8833, lng: 121.8833, annualTeuMillions: 35.3, category: 'Container Super-Hub', source: 'Zhejiang Seaport Group' },
  { id: 'port-cnszx', unlocode: 'CNSZX', name: 'Port of Shenzhen (Yantian)', city: 'Shenzhen', country: 'China', lat: 22.5740, lng: 114.2740, annualTeuMillions: 29.9, category: 'Container Super-Hub', source: 'Shenzhen Port' },
  { id: 'port-cnqdo', unlocode: 'CNTAO', name: 'Port of Qingdao', city: 'Qingdao', country: 'China', lat: 36.0460, lng: 120.2330, annualTeuMillions: 30.0, category: 'Container Super-Hub', source: 'Shandong Port Group' },
  { id: 'port-krpus', unlocode: 'KRPUS', name: 'Port of Busan', city: 'Busan', country: 'South Korea', lat: 35.0950, lng: 129.0400, annualTeuMillions: 23.1, category: 'Container Super-Hub', source: 'Busan Port Authority' },
  { id: 'port-hkhkg', unlocode: 'HKHKG', name: 'Port of Hong Kong (Kwai Tsing)', city: 'Hong Kong', country: 'Hong Kong', lat: 22.3370, lng: 114.1150, annualTeuMillions: 14.4, category: 'Container Super-Hub', source: 'HK Marine Department' },
  { id: 'port-twkhh', unlocode: 'TWKHH', name: 'Port of Kaohsiung', city: 'Kaohsiung', country: 'Taiwan', lat: 22.6150, lng: 120.2790, annualTeuMillions: 8.8, category: 'Container Super-Hub', source: 'TIPC Taiwan' },
  { id: 'port-aejea', unlocode: 'AEJEA', name: 'Port of Jebel Ali', city: 'Dubai', country: 'United Arab Emirates', lat: 25.0116, lng: 55.0617, annualTeuMillions: 14.0, category: 'Container Super-Hub', source: 'DP World' },
  { id: 'port-innhv', unlocode: 'INNSA', name: 'Jawaharlal Nehru Port (JNPT)', city: 'Mumbai', country: 'India', lat: 18.9499, lng: 72.9515, annualTeuMillions: 6.4, category: 'Container Super-Hub', source: 'JNPA & Sagarmala' },
  { id: 'port-inmun', unlocode: 'INMUN', name: 'Mundra Port', city: 'Kutch', country: 'India', lat: 22.7400, lng: 69.7050, annualTeuMillions: 7.4, category: 'Container Super-Hub', source: 'Adani Ports / Sagarmala' },
  { id: 'port-lkcmb', unlocode: 'LKCMB', name: 'Port of Colombo', city: 'Colombo', country: 'Sri Lanka', lat: 6.9460, lng: 79.8440, annualTeuMillions: 7.0, category: 'Container Super-Hub', source: 'SLPA' },
  { id: 'port-usanp', unlocode: 'USLAX', name: 'Port of Los Angeles & Long Beach', city: 'Los Angeles', country: 'United States', lat: 33.7432, lng: -118.2673, annualTeuMillions: 19.0, category: 'Container Super-Hub', source: 'US MARAD' },
  { id: 'port-usnyc', unlocode: 'USNYC', name: 'Port of New York & New Jersey', city: 'Newark / NY', country: 'United States', lat: 40.6683, lng: -74.1460, annualTeuMillions: 7.8, category: 'Container Super-Hub', source: 'PANYNJ' },
  { id: 'port-brssz', unlocode: 'BRSSZ', name: 'Port of Santos', city: 'Santos', country: 'Brazil', lat: -23.9535, lng: -46.3100, annualTeuMillions: 4.8, category: 'Container Super-Hub', source: 'Santos Port Authority' },
  // Liquid Bulk / LNG
  { id: 'port-ushou', unlocode: 'USHOU', name: 'Port of Houston Ship Channel', city: 'Houston', country: 'United States', lat: 29.7355, lng: -95.2650, annualTeuMillions: 3.8, category: 'Liquid Bulk / LNG', source: 'Port Houston' },
  { id: 'port-aefjr', unlocode: 'AEFJR', name: 'Port of Fujairah Oil Bunkering Hub', city: 'Fujairah', country: 'United Arab Emirates', lat: 25.1740, lng: 56.3640, annualTeuMillions: 0.4, category: 'Liquid Bulk / LNG', source: 'Port of Fujairah' },
  { id: 'port-auphe', unlocode: 'AUPHE', name: 'Port Hedland Iron Ore Terminal', city: 'Pilbara', country: 'Australia', lat: -20.3150, lng: 118.5750, annualTeuMillions: 0.1, category: 'Liquid Bulk / LNG', source: 'Pilbara Ports Authority' },
  { id: 'port-saynb', unlocode: 'SAYNB', name: 'Yanbu Commercial & Oil Terminal', city: 'Yanbu', country: 'Saudi Arabia', lat: 24.0889, lng: 38.0618, annualTeuMillions: 0.8, category: 'Liquid Bulk / LNG', source: 'Saudi Ports Authority' },
  // Strategic Chokepoint Ports
  { id: 'port-egpsu', unlocode: 'EGPSU', name: 'Port Said (Suez North)', city: 'Port Said', country: 'Egypt', lat: 31.2653, lng: 32.3019, annualTeuMillions: 4.1, category: 'Strategic Chokepoint Port', source: 'Suez Canal Authority' },
  { id: 'port-pabal', unlocode: 'PABLB', name: 'Port of Balboa (Panama Pacific)', city: 'Panama City', country: 'Panama', lat: 8.9554, lng: -79.5606, annualTeuMillions: 3.2, category: 'Strategic Chokepoint Port', source: 'Panama Maritime Authority' },
  { id: 'port-djjib', unlocode: 'DJJIB', name: 'Port of Djibouti (Doraleh)', city: 'Djibouti', country: 'Djibouti', lat: 11.5950, lng: 43.1050, annualTeuMillions: 1.0, category: 'Strategic Chokepoint Port', source: 'DPFZA Djibouti' },
  { id: 'port-omsll', unlocode: 'OMSLL', name: 'Port of Salalah', city: 'Salalah', country: 'Oman', lat: 16.9390, lng: 54.0060, annualTeuMillions: 4.5, category: 'Strategic Chokepoint Port', source: 'Port of Salalah' },
  { id: 'port-irzbr', unlocode: 'IRZBR', name: 'Chabahar Port (Shahid Beheshti)', city: 'Chabahar', country: 'Iran', lat: 25.2919, lng: 60.6130, annualTeuMillions: 0.3, category: 'Strategic Chokepoint Port', source: 'NGA World Port Index' },
  { id: 'port-pkgwd', unlocode: 'PKGWD', name: 'Gwadar Deep-Sea Port', city: 'Gwadar', country: 'Pakistan', lat: 25.1180, lng: 62.3330, annualTeuMillions: 0.2, category: 'Strategic Chokepoint Port', source: 'NGA World Port Index' },
  { id: 'port-scpov', unlocode: 'SCPOV', name: 'Port Victoria Deepwater Harbor', city: 'Victoria, Mahé', country: 'Seychelles', lat: -4.6247, lng: 55.4578, annualTeuMillions: 0.25, category: 'Strategic Chokepoint Port', source: 'Seychelles Ports Authority' },
  { id: 'port-zadur', unlocode: 'ZADUR', name: 'Port of Durban', city: 'Durban', country: 'South Africa', lat: -29.8740, lng: 31.0280, annualTeuMillions: 2.6, category: 'Strategic Chokepoint Port', source: 'Transnet NPA' },
  { id: 'port-kemba', unlocode: 'KEMBA', name: 'Port of Mombasa (Kilindini)', city: 'Mombasa', country: 'Kenya', lat: -4.0600, lng: 39.6400, annualTeuMillions: 1.6, category: 'Strategic Chokepoint Port', source: 'Kenya Ports Authority' },
];

/* ============================================================================
 * 4. ENERGY SITES (25 sites) & STRATEGIC PIPELINES (7 polylines)
 * ========================================================================== */

export const GLOBAL_ENERGY_SITES: StrategicEnergySite[] = [
  // Nuclear
  { id: 'nuc-zaporizhzhia', name: 'Zaporizhzhia Nuclear Power Plant', type: 'Nuclear Generation', country: 'Ukraine', lat: 47.5108, lng: 34.5844, capacity: '5,700 MW (6 x 950 MWe)', source: 'IAEA PRIS' },
  { id: 'nuc-barakah', name: 'Barakah Nuclear Energy Plant', type: 'Nuclear Generation', country: 'United Arab Emirates', lat: 23.9683, lng: 52.2358, capacity: '5,600 MW (4 x 1,400 MWe)', source: 'ENEC / IAEA' },
  { id: 'nuc-kudankulam', name: 'Kudankulam Nuclear Power Plant', type: 'Nuclear Generation', country: 'India', lat: 8.1697, lng: 77.7125, capacity: '2,000 MW active (6,000 MW planned)', source: 'NPCIL India' },
  { id: 'nuc-fukushima', name: 'Fukushima Daiichi Complex', type: 'Nuclear Generation', country: 'Japan', lat: 37.4214, lng: 141.0326, capacity: 'Decommissioning & monitoring', source: 'TEPCO / NRA' },
  { id: 'nuc-gravelines', name: 'Gravelines Nuclear Station', type: 'Nuclear Generation', country: 'France', lat: 51.0153, lng: 2.1361, capacity: '5,460 MW (6 x 910 MWe)', source: 'EDF / IAEA' },
  { id: 'nuc-paloverde', name: 'Palo Verde Generating Station', type: 'Nuclear Generation', country: 'United States', lat: 33.3881, lng: -112.8617, capacity: '3,937 MW (3 reactors)', source: 'US NRC' },
  { id: 'nuc-kori', name: 'Kori / Saeul Nuclear Complex', type: 'Nuclear Generation', country: 'South Korea', lat: 35.3210, lng: 129.2900, capacity: '5,900+ MW multi-unit', source: 'KHNP / IAEA' },
  { id: 'nuc-olkiluoto', name: 'Olkiluoto Nuclear Power Plant', type: 'Nuclear Generation', country: 'Finland', lat: 61.2367, lng: 21.4408, capacity: '3,380 MW (EPR OL3 active)', source: 'TVO Finland' },
  { id: 'nuc-taishan', name: 'Taishan Nuclear Power Plant', type: 'Nuclear Generation', country: 'China', lat: 21.9178, lng: 112.9817, capacity: '3,320 MW (2 x EPR)', source: 'IAEA PRIS' },
  // LNG
  { id: 'lng-raslaffan', name: 'Ras Laffan LNG Liquefaction', type: 'LNG Liquefaction / Import', country: 'Qatar', lat: 25.9189, lng: 51.5361, capacity: '77 MTPA (expanding to 126)', source: 'QatarEnergy' },
  { id: 'lng-maasvlakte', name: 'Gate Terminal Maasvlakte LNG', type: 'LNG Liquefaction / Import', country: 'Netherlands', lat: 51.9610, lng: 4.0530, capacity: '16 BCM/yr regasification', source: 'Gasunie / Vopak' },
  { id: 'lng-sabine', name: 'Sabine Pass LNG Export Terminal', type: 'LNG Liquefaction / Import', country: 'United States', lat: 29.7478, lng: -93.8675, capacity: '30 MTPA export', source: 'US EIA / Cheniere' },
  { id: 'lng-snohvit', name: 'Hammerfest / Snøhvit LNG', type: 'LNG Liquefaction / Import', country: 'Norway', lat: 70.6889, lng: 23.6061, capacity: '4.3 MTPA Arctic LNG', source: 'Equinor' },
  { id: 'lng-bintulu', name: 'Malaysia LNG Bintulu Complex', type: 'LNG Liquefaction / Import', country: 'Malaysia', lat: 3.2660, lng: 113.0690, capacity: '29.3 MTPA', source: 'Petronas' },
  { id: 'lng-dahej', name: 'Dahej LNG Import Terminal', type: 'LNG Liquefaction / Import', country: 'India', lat: 21.7030, lng: 72.5210, capacity: '17.5 MTPA regasification', source: 'Petronet LNG' },
  { id: 'lng-gladstone', name: 'Gladstone / Curtis Island LNG', type: 'LNG Liquefaction / Import', country: 'Australia', lat: -23.7700, lng: 151.2100, capacity: '25.3 MTPA', source: 'AEMO Australia' },
  // Refineries & Petrochemical
  { id: 'ref-jamnagar', name: 'Jamnagar Refinery Complex', type: 'Refinery & Petrochemical', country: 'India', lat: 22.3550, lng: 69.8600, capacity: '1.24M bpd (World’s largest)', source: 'Reliance Industries' },
  { id: 'ref-jurong', name: 'Jurong Island Petrochemical Hub', type: 'Refinery & Petrochemical', country: 'Singapore', lat: 1.2700, lng: 103.7100, capacity: '1.5M bpd + 11 MTPA LNG', source: 'JTC / SLNG' },
  { id: 'ref-ulsan', name: 'SK Energy Ulsan Refinery', type: 'Refinery & Petrochemical', country: 'South Korea', lat: 35.5020, lng: 129.3430, capacity: '840,000 bpd', source: 'SK Innovation' },
  { id: 'ref-ruwais', name: 'Ruwais Refining & Petrochemical', type: 'Refinery & Petrochemical', country: 'United Arab Emirates', lat: 24.1110, lng: 52.7300, capacity: '922,000 bpd', source: 'ADNOC' },
  { id: 'ref-baytown', name: 'Baytown Refinery Complex', type: 'Refinery & Petrochemical', country: 'United States', lat: 29.7440, lng: -95.0120, capacity: '564,000 bpd', source: 'US EIA' },
  // Strategic Pipeline Hub
  { id: 'pipe-druzhba-hub', name: 'Druzhba Mozyr Junction', type: 'Strategic Pipeline Hub', country: 'Belarus', lat: 52.0500, lng: 29.2500, capacity: '1.4M bpd transmission', source: 'IEA' },
  // Renewable Mega-Parks
  { id: 'ren-bhadla', name: 'Bhadla Solar Park', type: 'Renewable Mega-Park', country: 'India', lat: 27.5370, lng: 71.9150, capacity: '2,245 MW solar PV', source: 'MNRE India' },
  { id: 'ren-khavda', name: 'Khavda Hybrid Renewable Park', type: 'Renewable Mega-Park', country: 'India', lat: 23.8500, lng: 69.7200, capacity: '30,000 MW planned solar+wind', source: 'MNRE India' },
  { id: 'ren-noor', name: 'Noor Ouarzazate CSP Solar', type: 'Renewable Mega-Park', country: 'Morocco', lat: 30.9960, lng: -6.8680, capacity: '580 MW CSP+PV', source: 'MASEN Morocco' },
  { id: 'ren-hornsea', name: 'Hornsea Offshore Wind Farm', type: 'Renewable Mega-Park', country: 'United Kingdom', lat: 53.8830, lng: 1.7900, capacity: '2,500+ MW offshore wind', source: 'Ørsted / Crown Estate' },
  { id: 'ren-tengger', name: 'Tengger Desert Solar Park', type: 'Renewable Mega-Park', country: 'China', lat: 37.5500, lng: 105.0300, capacity: '1,547 MW solar PV', source: 'IEA Renewables' },
];

export const GLOBAL_STRATEGIC_PIPELINES: StrategicPipeline[] = [
  {
    id: 'pl-druzhba', name: 'Druzhba Crude Oil Pipeline', commodity: 'Crude Oil', lengthKm: 4000, capacity: '1.4M bpd',
    countries: ['Russia', 'Belarus', 'Ukraine', 'Poland', 'Germany', 'Czechia', 'Slovakia', 'Hungary'],
    path: [{ lat: 54.90, lng: 52.30 }, { lat: 52.05, lng: 29.25 }, { lat: 52.40, lng: 17.00 }, { lat: 52.40, lng: 14.30 }],
    source: 'IEA Global Energy Infrastructure',
  },
  {
    id: 'pl-power-siberia', name: 'Power of Siberia Gas Pipeline', commodity: 'Natural Gas', lengthKm: 3000, capacity: '38 BCM/year',
    countries: ['Russia', 'China'],
    path: [{ lat: 59.50, lng: 112.50 }, { lat: 56.50, lng: 121.00 }, { lat: 50.28, lng: 127.53 }, { lat: 45.75, lng: 126.64 }, { lat: 39.90, lng: 116.40 }],
    source: 'Gazprom / CNPC Public Disclosures',
  },
  {
    id: 'pl-btc', name: 'Baku – Tbilisi – Ceyhan (BTC)', commodity: 'Crude Oil', lengthKm: 1768, capacity: '1.0M bpd',
    countries: ['Azerbaijan', 'Georgia', 'Turkey'],
    path: [{ lat: 40.20, lng: 49.80 }, { lat: 41.72, lng: 44.79 }, { lat: 39.90, lng: 41.27 }, { lat: 36.88, lng: 35.95 }],
    source: 'bp / SOCAR Public Data',
  },
  {
    id: 'pl-tanap', name: 'TANAP / Southern Gas Corridor', commodity: 'Natural Gas', lengthKm: 1850, capacity: '16–31 BCM/year',
    countries: ['Azerbaijan', 'Georgia', 'Turkey', 'Greece', 'Albania', 'Italy'],
    path: [{ lat: 41.72, lng: 44.79 }, { lat: 40.90, lng: 38.00 }, { lat: 40.20, lng: 29.00 }, { lat: 40.90, lng: 24.40 }, { lat: 40.35, lng: 18.17 }],
    source: 'TANAP Consortium',
  },
  {
    id: 'pl-petroline', name: 'Saudi East–West Petroline', commodity: 'Crude Oil', lengthKm: 1200, capacity: '5.0M bpd',
    countries: ['Saudi Arabia'],
    path: [{ lat: 25.93, lng: 49.67 }, { lat: 24.71, lng: 46.67 }, { lat: 24.09, lng: 38.06 }],
    source: 'US EIA Hormuz Bypass Analysis',
  },
  {
    id: 'pl-taps', name: 'Trans-Alaska Pipeline System (TAPS)', commodity: 'Crude Oil', lengthKm: 1288, capacity: '2.1M bpd peak',
    countries: ['United States'],
    path: [{ lat: 70.25, lng: -148.35 }, { lat: 64.84, lng: -147.72 }, { lat: 61.13, lng: -146.35 }],
    source: 'Alyeska / US EIA',
  },
  {
    id: 'pl-west-east', name: 'West–East China Gas Pipeline', commodity: 'Natural Gas', lengthKm: 4000, capacity: '30 BCM/year',
    countries: ['China'],
    path: [{ lat: 41.70, lng: 86.10 }, { lat: 39.70, lng: 98.50 }, { lat: 34.26, lng: 108.94 }, { lat: 31.23, lng: 121.47 }],
    source: 'PipeChina / IEA',
  },
];

/* ============================================================================
 * 5. DAMS, HYDROPOWER & COASTAL BARRIERS (20 real sites)
 * ========================================================================== */

export const GLOBAL_STRATEGIC_DAMS: StrategicDamReservoir[] = [
  { id: 'dam-three-gorges', name: 'Three Gorges Dam (Sanxia)', category: 'mega_hydro', river: 'Yangtze River', country: 'China', lat: 30.8261, lng: 111.0078, installedCapacityMw: 22500, reservoirVolumeKm3: 39.3, source: 'CTGC' },
  { id: 'dam-baihetan', name: 'Baihetan Hydropower Station', category: 'mega_hydro', river: 'Jinsha / Yangtze', country: 'China', lat: 27.2230, lng: 102.9030, installedCapacityMw: 16000, reservoirVolumeKm3: 20.6, source: 'CTGC' },
  { id: 'dam-itaipu', name: 'Itaipu Dam', category: 'mega_hydro', river: 'Paraná River', country: 'Brazil / Paraguay', lat: -25.4089, lng: -54.5889, installedCapacityMw: 14000, reservoirVolumeKm3: 29.0, source: 'Itaipu Binacional' },
  { id: 'dam-xiluodu', name: 'Xiluodu Dam', category: 'mega_hydro', river: 'Jinsha / Yangtze', country: 'China', lat: 28.2600, lng: 103.6500, installedCapacityMw: 13860, reservoirVolumeKm3: 12.7, source: 'CTGC' },
  { id: 'dam-guri', name: 'Guri Dam (Simón Bolívar)', category: 'mega_hydro', river: 'Caroní River', country: 'Venezuela', lat: 7.7658, lng: -62.9981, installedCapacityMw: 10235, reservoirVolumeKm3: 135.0, source: 'CORPOELEC' },
  { id: 'dam-tucurui', name: 'Tucuruí Dam', category: 'mega_hydro', river: 'Tocantins River', country: 'Brazil', lat: -3.8317, lng: -49.6525, installedCapacityMw: 8370, reservoirVolumeKm3: 45.5, source: 'Eletrobras' },
  { id: 'dam-grand-coulee', name: 'Grand Coulee Dam', category: 'mega_hydro', river: 'Columbia River', country: 'United States', lat: 47.9558, lng: -118.9814, installedCapacityMw: 6809, reservoirVolumeKm3: 11.6, source: 'USBR' },
  { id: 'dam-sayano', name: 'Sayano–Shushenskaya Dam', category: 'mega_hydro', river: 'Yenisei River', country: 'Russia', lat: 52.8256, lng: 91.3708, installedCapacityMw: 6400, reservoirVolumeKm3: 31.3, source: 'RusHydro' },
  { id: 'dam-krasnoyarsk', name: 'Krasnoyarsk Dam', category: 'mega_hydro', river: 'Yenisei River', country: 'Russia', lat: 55.9350, lng: 92.2930, installedCapacityMw: 6000, reservoirVolumeKm3: 73.3, source: 'RusHydro' },
  { id: 'dam-gerd', name: 'Grand Ethiopian Renaissance Dam (GERD)', category: 'mega_hydro', river: 'Blue Nile', country: 'Ethiopia', lat: 11.2150, lng: 35.0933, installedCapacityMw: 5150, reservoirVolumeKm3: 74.0, source: 'EEP Ethiopia' },
  { id: 'dam-tarbela', name: 'Tarbela Dam', category: 'mega_hydro', river: 'Indus River', country: 'Pakistan', lat: 34.0900, lng: 72.7000, installedCapacityMw: 4888, reservoirVolumeKm3: 13.7, source: 'WAPDA Pakistan' },
  // Storage & Multi-Purpose
  { id: 'dam-aswan', name: 'Aswan High Dam (Lake Nasser)', category: 'water_storage', river: 'Nile River', country: 'Egypt', lat: 23.9700, lng: 32.8800, installedCapacityMw: 2100, reservoirVolumeKm3: 132.0, source: 'MWRI Egypt' },
  { id: 'dam-hoover', name: 'Hoover Dam (Lake Mead)', category: 'water_storage', river: 'Colorado River', country: 'United States', lat: 36.0156, lng: -114.7378, installedCapacityMw: 2080, reservoirVolumeKm3: 35.2, source: 'USBR' },
  { id: 'dam-kariba', name: 'Kariba Dam', category: 'water_storage', river: 'Zambezi River', country: 'Zambia / Zimbabwe', lat: -16.5222, lng: 28.7617, installedCapacityMw: 2130, reservoirVolumeKm3: 185.0, source: 'Zambezi River Authority' },
  { id: 'dam-ataturk', name: 'Atatürk Dam (GAP)', category: 'water_storage', river: 'Euphrates River', country: 'Turkey', lat: 37.4820, lng: 38.3160, installedCapacityMw: 2400, reservoirVolumeKm3: 48.7, source: 'DSİ Turkey' },
  { id: 'dam-bhakra', name: 'Bhakra Dam (Gobind Sagar)', category: 'water_storage', river: 'Sutlej River', country: 'India', lat: 31.4106, lng: 76.4333, installedCapacityMw: 1325, reservoirVolumeKm3: 9.3, source: 'BBMB India' },
  { id: 'dam-tehri', name: 'Tehri Dam', category: 'water_storage', river: 'Bhagirathi River', country: 'India', lat: 30.3780, lng: 78.4800, installedCapacityMw: 1000, reservoirVolumeKm3: 3.5, source: 'THDC India' },
  { id: 'dam-tala', name: 'Tala Hydropower Complex', category: 'water_storage', river: 'Wangchu River', country: 'Bhutan', lat: 26.9600, lng: 89.6000, installedCapacityMw: 1020, reservoirVolumeKm3: 0.1, source: 'DGPC Bhutan' },
  // Coastal / Storm Surge Barriers
  { id: 'dam-afsluitdijk', name: 'Afsluitdijk Storm Enclosure', category: 'coastal_barrier', river: 'IJsselmeer / North Sea', country: 'Netherlands', lat: 53.0333, lng: 5.2500, installedCapacityMw: 0, reservoirVolumeKm3: 2.7, source: 'Rijkswaterstaat' },
  { id: 'dam-maeslantkering', name: 'Maeslantkering Storm Barrier', category: 'coastal_barrier', river: 'Nieuwe Waterweg', country: 'Netherlands', lat: 51.9553, lng: 4.1639, installedCapacityMw: 0, reservoirVolumeKm3: 0.2, source: 'Rijkswaterstaat' },
  { id: 'dam-thames-barrier', name: 'Thames Barrier', category: 'coastal_barrier', river: 'River Thames', country: 'United Kingdom', lat: 51.4975, lng: 0.0369, installedCapacityMw: 0, reservoirVolumeKm3: 0.1, source: 'Environment Agency UK' },
  { id: 'dam-mose', name: 'MOSE Venice Lagoon Barriers', category: 'coastal_barrier', river: 'Adriatic / Lagoon', country: 'Italy', lat: 45.4250, lng: 12.4260, installedCapacityMw: 0, reservoirVolumeKm3: 0.5, source: 'Consorzio Venezia Nuova' },
];

/* ============================================================================
 * 6. STRATEGIC HIGHWAY CORRIDORS (7 polylines)
 * ========================================================================== */

export const GLOBAL_HIGHWAY_CORRIDORS: StrategicHighwayCorridor[] = [
  {
    id: 'hwy-golden-quad', name: 'India Golden Quadrilateral', region: 'South Asia', lengthKm: 5846,
    countries: ['India'],
    path: [{ lat: 28.61, lng: 77.21 }, { lat: 22.57, lng: 88.36 }, { lat: 13.08, lng: 80.27 }, { lat: 19.07, lng: 72.88 }, { lat: 28.61, lng: 77.21 }],
    source: 'NHAI India',
  },
  {
    id: 'hwy-ah1', name: 'Asian Highway 1 (Tokyo – Istanbul)', region: 'Eurasia', lengthKm: 20557,
    countries: ['Japan', 'South Korea', 'China', 'Vietnam', 'Thailand', 'Myanmar', 'India', 'Pakistan', 'Iran', 'Turkey'],
    path: [{ lat: 35.68, lng: 139.69 }, { lat: 37.56, lng: 126.98 }, { lat: 31.23, lng: 121.47 }, { lat: 21.03, lng: 105.85 }, { lat: 13.75, lng: 100.50 }, { lat: 22.57, lng: 88.36 }, { lat: 28.61, lng: 77.21 }, { lat: 35.69, lng: 51.39 }, { lat: 41.01, lng: 28.97 }],
    source: 'UNESCAP Asian Highway Network',
  },
  {
    id: 'hwy-e40', name: 'European Route E40 (Calais – Ridder)', region: 'Europe / Central Asia', lengthKm: 8500,
    countries: ['France', 'Belgium', 'Germany', 'Poland', 'Ukraine', 'Russia', 'Kazakhstan'],
    path: [{ lat: 50.95, lng: 1.86 }, { lat: 50.85, lng: 4.35 }, { lat: 51.05, lng: 13.74 }, { lat: 50.06, lng: 19.94 }, { lat: 50.45, lng: 30.52 }, { lat: 48.70, lng: 44.51 }, { lat: 41.30, lng: 69.24 }],
    source: 'UNECE AGR',
  },
  {
    id: 'hwy-trans-sib', name: 'Trans-Siberian Highway (M51–M60)', region: 'Russia', lengthKm: 11000,
    countries: ['Russia'],
    path: [{ lat: 59.93, lng: 30.33 }, { lat: 55.75, lng: 37.62 }, { lat: 56.84, lng: 60.61 }, { lat: 55.01, lng: 82.93 }, { lat: 52.29, lng: 104.28 }, { lat: 52.05, lng: 113.47 }, { lat: 48.48, lng: 135.07 }, { lat: 43.12, lng: 131.89 }],
    source: 'Rosavtodor',
  },
  {
    id: 'hwy-i80', name: 'US Interstate I-80 (SF – NY)', region: 'North America', lengthKm: 4666,
    countries: ['United States'],
    path: [{ lat: 37.77, lng: -122.42 }, { lat: 40.76, lng: -111.89 }, { lat: 41.26, lng: -95.93 }, { lat: 41.88, lng: -87.63 }, { lat: 40.86, lng: -73.97 }],
    source: 'FHWA USA',
  },
  {
    id: 'hwy-panam', name: 'Pan-American Highway (North–South)', region: 'Americas', lengthKm: 30000,
    countries: ['USA', 'Mexico', 'Panama', 'Colombia', 'Peru', 'Chile', 'Argentina'],
    path: [{ lat: 47.61, lng: -122.33 }, { lat: 32.72, lng: -117.16 }, { lat: 19.43, lng: -99.13 }, { lat: 8.98, lng: -79.52 }, { lat: 4.71, lng: -74.07 }, { lat: -12.05, lng: -77.04 }, { lat: -33.45, lng: -70.66 }, { lat: -34.60, lng: -58.38 }],
    source: 'OAS / Inter-American Highway',
  },
  {
    id: 'hwy-tah4', name: 'Trans-African Hwy 4 (Cairo – Cape Town)', region: 'Africa', lengthKm: 10228,
    countries: ['Egypt', 'Sudan', 'Ethiopia', 'Kenya', 'Tanzania', 'Zambia', 'Zimbabwe', 'Botswana', 'South Africa'],
    path: [{ lat: 30.04, lng: 31.24 }, { lat: 15.50, lng: 32.56 }, { lat: 9.03, lng: 38.74 }, { lat: -1.29, lng: 36.82 }, { lat: -15.39, lng: 28.32 }, { lat: -26.20, lng: 28.05 }, { lat: -33.92, lng: 18.42 }],
    source: 'UNECA Trans-African Highway',
  },
];

/* ============================================================================
 * 7. TERRAIN FEATURES: PEAKS, PASSES & OCEAN TRENCHES (18 sites)
 * ========================================================================== */

export const GLOBAL_TERRAIN_FEATURES: StrategicTerrainFeature[] = [
  { id: 'pk-everest', name: 'Mount Everest (Sagarmatha)', kind: 'peak', range: 'Himalayas', country: 'Nepal / China', lat: 27.9881, lng: 86.9250, elevationM: 8849, significance: 'Highest point above sea level on Earth.', source: 'Survey of Nepal / China' },
  { id: 'pk-k2', name: 'K2 (Mount Godwin-Austen)', kind: 'peak', range: 'Karakoram', country: 'Pakistan / China', lat: 35.8825, lng: 76.5133, elevationM: 8611, significance: 'Second-highest peak on Earth in the high Karakoram massif.', source: 'USGS / Alpine Archive' },
  { id: 'pk-montblanc', name: 'Mont Blanc', kind: 'peak', range: 'Alps', country: 'France / Italy', lat: 45.8326, lng: 6.8652, elevationM: 4806, significance: 'Highest summit in the Alps and Western Europe.', source: 'IGN France' },
  { id: 'pk-elbrus', name: 'Mount Elbrus', kind: 'peak', range: 'Caucasus', country: 'Russia', lat: 43.3499, lng: 42.4453, elevationM: 5642, significance: 'Highest peak in Europe and the Caucasus barrier.', source: 'Rosreestr' },
  { id: 'pk-kilimanjaro', name: 'Mount Kilimanjaro', kind: 'peak', range: 'Eastern Rift', country: 'Tanzania', lat: -3.0674, lng: 37.3556, elevationM: 5895, significance: 'Highest peak in Africa and tallest free-standing mountain.', source: 'TANAPA' },
  { id: 'pk-denali', name: 'Denali (Mount McKinley)', kind: 'peak', range: 'Alaska Range', country: 'United States', lat: 63.0695, lng: -151.0074, elevationM: 6190, significance: 'Highest mountain peak in North America.', source: 'USGS' },
  { id: 'pk-aconcagua', name: 'Aconcagua', kind: 'peak', range: 'Andes', country: 'Argentina', lat: -32.6532, lng: -70.0109, elevationM: 6961, significance: 'Highest peak in the Americas outside Asia.', source: 'IGN Argentina' },
  { id: 'pk-fuji', name: 'Mount Fuji', kind: 'peak', range: 'Honshu Arc', country: 'Japan', lat: 35.3606, lng: 138.7274, elevationM: 3776, significance: 'Iconic active stratovolcano near Greater Tokyo.', source: 'GSI Japan' },
  // Strategic Passes
  { id: 'ps-khyber', name: 'Khyber Pass', kind: 'pass', range: 'Hindu Kush / Spin Ghar', country: 'Pakistan / Afghanistan', lat: 34.0933, lng: 71.1475, elevationM: 1070, significance: 'Historic corridor linking Central Asia and the Indian subcontinent.', source: 'Open GeoNames' },
  { id: 'ps-nathula', name: 'Nathu La Pass', kind: 'pass', range: 'Eastern Himalayas', country: 'India / China', lat: 27.3866, lng: 88.8307, elevationM: 4310, significance: 'High-altitude trade and strategic border pass between Sikkim and Tibet.', source: 'Survey of India' },
  { id: 'ps-karakoram', name: 'Khunjerab Pass', kind: 'pass', range: 'Karakoram', country: 'Pakistan / China', lat: 36.8492, lng: 75.4267, elevationM: 4693, significance: 'Highest paved international border crossing on the Karakoram Highway.', source: 'Open GeoNames' },
  { id: 'ps-brenner', name: 'Brenner Pass', kind: 'pass', range: 'Eastern Alps', country: 'Austria / Italy', lat: 47.0033, lng: 11.5056, elevationM: 1370, significance: 'Lowest major north–south Alpine road/rail transit corridor.', source: 'EuroGeographics' },
  { id: 'ps-tibet', name: 'Tibetan Plateau (Qinghai-Tibet)', kind: 'pass', range: 'Third Pole', country: 'China', lat: 33.5000, lng: 88.0000, elevationM: 4500, significance: 'Source region for Yangtze, Yellow, Mekong, Indus & Brahmaputra rivers.', source: 'UNEP / ICIMOD' },
  // Ocean Trenches
  { id: 'tr-mariana', name: 'Mariana Trench (Challenger Deep)', kind: 'trench', range: 'Western Pacific', country: 'International Waters', lat: 11.3493, lng: 142.1996, elevationM: -10935, significance: 'Deepest known oceanic trench on Earth.', source: 'GEBCO / NOAA' },
  { id: 'tr-tonga', name: 'Tonga Trench (Horizon Deep)', kind: 'trench', range: 'South Pacific', country: 'International Waters', lat: -23.2583, lng: -174.7267, elevationM: -10882, significance: 'Second-deepest oceanic trench; major subduction zone.', source: 'GEBCO' },
  { id: 'tr-java', name: 'Java / Sunda Trench', kind: 'trench', range: 'Indian Ocean', country: 'Indonesia (offshore)', lat: -10.3000, lng: 109.9700, elevationM: -7290, significance: 'Primary Indian Ocean tectonic subduction trench.', source: 'GEBCO / NOAA' },
  { id: 'tr-puerto', name: 'Puerto Rico Trench', kind: 'trench', range: 'North Atlantic', country: 'Atlantic (offshore)', lat: 19.7000, lng: -67.3000, elevationM: -8376, significance: 'Deepest point in the Atlantic Ocean.', source: 'NOAA NCEI' },
];

/* ============================================================================
 * 8. ADMIN BOUNDARY TRI-POINTS & SUB-NATIONAL CAPITALS (18 sites)
 * ========================================================================== */

export const GLOBAL_ADMIN_POINTS: StrategicAdminPoint[] = [
  // International Tri-Points & Strategic Corridors
  { id: 'tri-siliguri', name: 'Siliguri Corridor ("Chicken’s Neck")', kind: 'tripoint', region: 'South Asia', countries: ['India', 'Nepal', 'Bhutan', 'Bangladesh'], lat: 26.6200, lng: 88.2400, significance: '~22 km narrow land bridge connecting Northeast India to the mainland.', source: 'Survey of India' },
  { id: 'tri-wakhan', name: 'Wakhan Corridor / Wakhjir', kind: 'tripoint', region: 'Central / South Asia', countries: ['Afghanistan', 'Tajikistan', 'China', 'Pakistan'], lat: 37.0900, lng: 74.8800, significance: 'Narrow high-altitude geopolitical buffer corridor in the Pamirs.', source: 'UN Geospatial' },
  { id: 'tri-fergana', name: 'Fergana Valley Tri-Border', kind: 'tripoint', region: 'Central Asia', countries: ['Uzbekistan', 'Kyrgyzstan', 'Tajikistan'], lat: 40.3800, lng: 71.7800, significance: 'Densely populated intermontane agricultural valley with complex enclaves.', source: 'UN Geospatial' },
  { id: 'tri-golden', name: 'Golden Triangle (Sop Ruak)', kind: 'tripoint', region: 'Southeast Asia', countries: ['Thailand', 'Laos', 'Myanmar'], lat: 20.3547, lng: 100.0819, significance: 'Mekong–Ruak confluence bordering three ASEAN states.', source: 'MRC / ASEAN' },
  { id: 'tri-schengen', name: 'Schengen Three-Country Point', kind: 'tripoint', region: 'Western Europe', countries: ['Luxembourg', 'Germany', 'France'], lat: 49.4694, lng: 6.3675, significance: 'Moselle river tripoint symbolizing the Schengen border-free area.', source: 'EuroGeographics' },
  { id: 'tri-tumen', name: 'Tumen River Tripoint', kind: 'tripoint', region: 'Northeast Asia', countries: ['China', 'Russia', 'North Korea'], lat: 42.4167, lng: 130.6367, significance: 'Strategic Sea of Japan river-mouth boundary junction.', source: 'UN Geospatial' },
  { id: 'tri-iguazu', name: 'Triple Frontier (Tres Fronteras)', kind: 'tripoint', region: 'South America', countries: ['Argentina', 'Brazil', 'Paraguay'], lat: -25.5950, lng: -54.5960, significance: 'Iguazú–Paraná river junction linking major Mercosur logistics hubs.', source: 'IGN / IBGE' },
  { id: 'tri-suwalki', name: 'Suwałki Gap Corridor', kind: 'tripoint', region: 'Baltic / Eastern Europe', countries: ['Poland', 'Lithuania', 'Belarus', 'Russia (Kaliningrad)'], lat: 54.1500, lng: 23.2500, significance: '~65 km strategic land corridor connecting Poland to the Baltic states.', source: 'NATO / EuroGeographics' },
  // Key Sub-National Capitals
  { id: 'sub-tx', name: 'Austin (Texas State Capital)', kind: 'state_capital', region: 'North America', countries: ['United States'], lat: 30.2747, lng: -97.7404, significance: 'Energy, semiconductor & aerospace capital of Texas.', source: 'US Census TIGER' },
  { id: 'sub-ca', name: 'Sacramento (California Capital)', kind: 'state_capital', region: 'North America', countries: ['United States'], lat: 38.5767, lng: -121.4936, significance: 'Administrative seat of the world’s 5th-largest sub-national economy.', source: 'US Census TIGER' },
  { id: 'sub-mh', name: 'Mumbai (Maharashtra Capital)', kind: 'state_capital', region: 'South Asia', countries: ['India'], lat: 19.0760, lng: 72.8777, significance: 'Financial and maritime capital of India.', source: 'Census of India' },
  { id: 'sub-gd', name: 'Guangzhou (Guangdong Capital)', kind: 'state_capital', region: 'East Asia', countries: ['China'], lat: 23.1291, lng: 113.2644, significance: 'Anchor capital of the Pearl River Delta manufacturing hub.', source: 'NBS China' },
  { id: 'sub-by', name: 'Munich (Bavaria State Capital)', kind: 'state_capital', region: 'Europe', countries: ['Germany'], lat: 48.1351, lng: 11.5820, significance: 'Key industrial and aerospace state capital of Germany.', source: 'Eurostat NUTS' },
  { id: 'sub-sp', name: 'São Paulo (State Capital)', kind: 'state_capital', region: 'South America', countries: ['Brazil'], lat: -23.5505, lng: -46.6333, significance: 'Largest metropolitan & financial center in the Southern Hemisphere.', source: 'IBGE Brazil' },
  { id: 'sub-wa', name: 'Perth (Western Australia Capital)', kind: 'state_capital', region: 'Oceania', countries: ['Australia'], lat: -31.9505, lng: 115.8605, significance: 'Indian Ocean resource & LNG administrative hub.', source: 'ABS Australia' },
  { id: 'sub-ka', name: 'Bengaluru (Karnataka Capital)', kind: 'state_capital', region: 'South Asia', countries: ['India'], lat: 12.9716, lng: 77.5946, significance: 'India’s primary aerospace, defense R&D, and software capital.', source: 'Census of India' },
];

/* ============================================================================
 * 9. INTERMODAL RAIL HUBS (10 sites)
 * ========================================================================== */

export const GLOBAL_RAIL_HUBS: StrategicRailHub[] = [
  { id: 'rh-duisburg', name: 'Duisburg Intermodal Terminal (Duit)', city: 'Duisburg', country: 'Germany', lat: 51.4344, lng: 6.7220, role: 'World’s largest inland rail-river container port', source: 'duisport' },
  { id: 'rh-malaszewicze', name: 'Małaszewicze Gauge-Change Hub', city: 'Terespol', country: 'Poland', lat: 52.0430, lng: 23.5300, role: 'Primary EU 1435 mm / 1520 mm rail gateway', source: 'PKP Cargo' },
  { id: 'rh-khorgos', name: 'Khorgos Gateway Dry Port', city: 'Zhytysu', country: 'Kazakhstan / China', lat: 44.2050, lng: 80.4150, role: 'Major Eurasian trans-continental rail dry port', source: 'KTZ Express' },
  { id: 'rh-xian', name: 'Xi’an International Port Station', city: 'Xi’an', country: 'China', lat: 34.3750, lng: 109.0450, role: 'Leading departure hub for China–Europe rail freight', source: 'China Railway' },
  { id: 'rh-chicago', name: 'Chicago Rail Classification Hub', city: 'Chicago', country: 'United States', lat: 41.8400, lng: -87.7200, role: 'North America’s largest rail interchange (6 Class I)', source: 'FRA / AAR' },
  { id: 'rh-stpancras', name: 'London St Pancras International', city: 'London', country: 'United Kingdom', lat: 51.5319, lng: -0.1263, role: 'HS1 & Eurostar Channel Tunnel terminus', source: 'Network Rail' },
  { id: 'rh-tokyo', name: 'Tokyo Station Shinkansen Hub', city: 'Tokyo', country: 'Japan', lat: 35.6812, lng: 139.7671, role: 'Central terminus of Japan’s high-speed rail network', source: 'JR East / Central' },
  { id: 'rh-delhi', name: 'New Delhi / Tughlakabad ICD', city: 'New Delhi', country: 'India', lat: 28.5100, lng: 77.2900, role: 'Major Indian Railways & DFC freight hub', source: 'CONCOR / IR' },
  { id: 'rh-zurich', name: 'Zürich HB Alpine Rail Hub', city: 'Zurich', country: 'Switzerland', lat: 47.3779, lng: 8.5402, role: 'Primary European Gotthard base tunnel interchange', source: 'SBB CFF FFS' },
  { id: 'rh-moscow', name: 'Moscow Yaroslavsky Terminal', city: 'Moscow', country: 'Russia', lat: 55.7764, lng: 37.6572, role: 'Western terminus of the Trans-Siberian Railway', source: 'RZD' },
];

/* ============================================================================
 * 10. MARITIME CHOKEPOINTS (11 bottlenecks)
 * ========================================================================== */

export const GLOBAL_MARITIME_CHOKEPOINTS: MaritimeChokepoint[] = [
  { id: 'chk-hormuz', name: 'Strait of Hormuz', region: 'Persian Gulf', lat: 26.5667, lng: 56.2500, widthKm: '39 km (21 NM)', dailyFlow: '~20.9M bpd oil + 20% global LNG', significance: 'World’s most critical oil transit chokepoint.', source: 'US EIA World Oil Transit Chokepoints' },
  { id: 'chk-malacca', name: 'Strait of Malacca', region: 'Southeast Asia', lat: 2.5000, lng: 101.2000, widthKm: '2.8 km (Phillips Channel)', dailyFlow: '~23.7M bpd + 30% global trade', significance: 'Primary maritime artery between Indian Ocean and East Asia.', source: 'US EIA / IMO' },
  { id: 'chk-babelmandeb', name: 'Bab-el-Mandeb Strait', region: 'Red Sea / Gulf of Aden', lat: 12.5833, lng: 43.3333, widthKm: '29 km', dailyFlow: '~8.8M bpd + Suez container trade', significance: 'Southern gateway controlling access to the Red Sea & Suez Canal.', source: 'US EIA' },
  { id: 'chk-suez', name: 'Suez Canal Chokepoint', region: 'Egypt', lat: 30.5852, lng: 32.3330, widthKm: '0.2 km single/dual lanes', dailyFlow: '~12% global seaborne trade', significance: 'Shortest maritime link between Europe and Asia.', source: 'SCA / UNCTAD' },
  { id: 'chk-panama', name: 'Panama Canal Chokepoint', region: 'Central America', lat: 9.0800, lng: -79.6800, widthKm: '0.03–0.05 km lock chambers', dailyFlow: '~5% global maritime trade', significance: 'Inter-oceanic link bypassing Cape Horn.', source: 'ACP / UNCTAD' },
  { id: 'chk-gibraltar', name: 'Strait of Gibraltar', region: 'Western Mediterranean', lat: 35.9667, lng: -5.5833, widthKm: '14.3 km', dailyFlow: '~100,000+ vessels/year', significance: 'Sole natural maritime entry between Atlantic and Mediterranean.', source: 'IMO / NATO Shipping' },
  { id: 'chk-bosphorus', name: 'Bosphorus & Turkish Straits', region: 'Black Sea / Marmara', lat: 41.1200, lng: 29.0700, widthKm: '0.7 km minimum', dailyFlow: '~3.7M bpd + Black Sea grain', significance: 'Regulated under 1936 Montreux Convention.', source: 'US EIA / Turkish Straits VTS' },
  { id: 'chk-lombok', name: 'Lombok & Makassar Strait', region: 'Indonesia', lat: -8.6500, lng: 115.7500, widthKm: '20 km', dailyFlow: 'Deep-draft Malacca bypass', significance: 'Alternative deep-water passage for ultra-large vessels.', source: 'IMO Archipelagic Sea Lanes' },
  { id: 'chk-taiwan', name: 'Taiwan Strait', region: 'East Asia', lat: 24.5000, lng: 119.5000, widthKm: '130–180 km', dailyFlow: '~48% global container fleet transits', significance: 'Vital commercial corridor connecting South and East China Seas.', source: 'UNCTAD / CSIS' },
  { id: 'chk-cape', name: 'Cape of Good Hope Route', region: 'Southern Africa', lat: -34.3568, lng: 18.4740, widthKm: 'Open ocean rounding', dailyFlow: 'Primary Suez diversion corridor', significance: 'Essential contingency route around Africa for EU–Asia trade.', source: 'IMO / UNCTAD' },
  { id: 'chk-giuk', name: 'GIUK Gap (Greenland–Iceland–UK)', region: 'North Atlantic', lat: 64.5000, lng: -12.0000, widthKm: 'Open North Atlantic passage', dailyFlow: 'Subsea cable & North Atlantic lane', significance: 'Key North Atlantic maritime and undersea corridor.', source: 'Open Geospatial Reference' },
];

/* ============================================================================
 * 11. CRITICAL INFRASTRUCTURE: CABLES, SPACEPORTS, BRIDGES, IXP/DESAL
 * ========================================================================== */

export const GLOBAL_CRITICAL_INFRA: CriticalInfraSite[] = [
  // Submarine Cable Landing Stations
  { id: 'cls-bude', name: 'Bude Subsea Cable Hub (Cornwall)', kind: 'cable_landing', city: 'Bude', country: 'United Kingdom', lat: 50.8266, lng: -4.5436, capacityOrSpec: '10+ transatlantic cables (TAT/Grace Hopper)', source: 'TeleGeography' },
  { id: 'cls-marseille', name: 'Marseille Subsea Cable Gateway', kind: 'cable_landing', city: 'Marseille', country: 'France', lat: 43.2965, lng: 5.3698, capacityOrSpec: '16+ cables (SEA-ME-WE, 2Africa, PEACE)', source: 'TeleGeography' },
  { id: 'cls-mumbai', name: 'Mumbai Subsea Landing Cluster', kind: 'cable_landing', city: 'Mumbai', country: 'India', lat: 19.0176, lng: 72.8162, capacityOrSpec: '15+ cables linking EU, ME & SG', source: 'TeleGeography' },
  { id: 'cls-tuas', name: 'Tuas / Changi Subsea Landing', kind: 'cable_landing', city: 'Singapore', country: 'Singapore', lat: 1.3350, lng: 103.9800, capacityOrSpec: '25+ international subsea systems', source: 'TeleGeography' },
  { id: 'cls-alexandria', name: 'Alexandria / Suez Fiber Corridor', kind: 'cable_landing', city: 'Alexandria', country: 'Egypt', lat: 31.2001, lng: 29.9187, capacityOrSpec: '~90% Europe–Asia terrestrial fiber bridge', source: 'TeleGeography' },
  { id: 'cls-ashburn-cls', name: 'Virginia Beach / MAREA Landing', kind: 'cable_landing', city: 'Virginia Beach', country: 'United States', lat: 36.8529, lng: -75.9780, capacityOrSpec: '200+ Tbps MAREA / Dunant / Brusa', source: 'TeleGeography' },
  { id: 'cls-chikura', name: 'Chikura Subsea Cable Landing', kind: 'cable_landing', city: 'Minamiboso', country: 'Japan', lat: 34.9760, lng: 139.9610, capacityOrSpec: 'Trans-Pacific fiber landing hub', source: 'TeleGeography' },
  { id: 'cls-fortaleza', name: 'Fortaleza Subsea Cable Hub', kind: 'cable_landing', city: 'Fortaleza', country: 'Brazil', lat: -3.7319, lng: -38.5267, capacityOrSpec: 'EllaLink, Monet, SACS transatlantic', source: 'TeleGeography' },
  // Spaceports
  { id: 'spc-ksc', name: 'Kennedy Space Center / Cape Canaveral', kind: 'spaceport', city: 'Florida', country: 'United States', lat: 28.5729, lng: -80.6490, capacityOrSpec: 'Orbital heavy-lift & crew launches', source: 'NASA / FAA' },
  { id: 'spc-vandenberg', name: 'Vandenberg Space Force Base', kind: 'spaceport', city: 'California', country: 'United States', lat: 34.7420, lng: -120.5724, capacityOrSpec: 'Polar & sun-synchronous orbits', source: 'US Space Force / FAA' },
  { id: 'spc-baikonur', name: 'Baikonur Cosmodrome', kind: 'spaceport', city: 'Baikonur', country: 'Kazakhstan', lat: 45.9646, lng: 63.3052, capacityOrSpec: 'Soyuz / Proton orbital complex', source: 'UN OOSA' },
  { id: 'spc-kourou', name: 'Guiana Space Centre (Kourou)', kind: 'spaceport', city: 'Kourou', country: 'French Guiana', lat: 5.2360, lng: -52.7686, capacityOrSpec: 'Ariane 6 / Vega equatorial launch', source: 'ESA / CNES' },
  { id: 'spc-sdsc', name: 'Satish Dhawan Space Centre (SHAR)', kind: 'spaceport', city: 'Sriharikota', country: 'India', lat: 13.7199, lng: 80.2304, capacityOrSpec: 'PSLV / GSLV / LVM3 orbital pads', source: 'ISRO India' },
  { id: 'spc-wenchang', name: 'Wenchang Space Launch Site', kind: 'spaceport', city: 'Hainan', country: 'China', lat: 19.6145, lng: 110.9511, capacityOrSpec: 'Long March 5 heavy-lift coastal pad', source: 'CNSA' },
  { id: 'spc-tanegashima', name: 'Tanegashima Space Center', kind: 'spaceport', city: 'Kagoshima', country: 'Japan', lat: 30.3910, lng: 130.9681, capacityOrSpec: 'H3 orbital launch complex', source: 'JAXA' },
  { id: 'spc-mahia', name: 'Rocket Lab Launch Complex 1', kind: 'spaceport', city: 'Mahia Peninsula', country: 'New Zealand', lat: -39.2615, lng: 177.8649, capacityOrSpec: 'Dedicated small-sat orbital complex', source: 'NZ Space Agency' },
  // Mega-Bridges & Tunnels
  { id: 'br-chunnel', name: 'Channel Tunnel (Eurotunnel)', kind: 'bridge_tunnel', city: 'Folkestone – Coquelles', country: 'UK / France', lat: 51.0125, lng: 1.5042, capacityOrSpec: '50.5 km subsea rail tunnel', source: 'Getlink' },
  { id: 'br-oresund', name: 'Øresund Bridge–Tunnel Link', kind: 'bridge_tunnel', city: 'Copenhagen – Malmö', country: 'Denmark / Sweden', lat: 55.5700, lng: 12.8300, capacityOrSpec: '16 km road/rail strait crossing', source: 'Øresundsbron' },
  { id: 'br-hzmb', name: 'Hong Kong–Zhuhai–Macau Bridge', kind: 'bridge_tunnel', city: 'Pearl River Delta', country: 'China', lat: 22.2800, lng: 113.7800, capacityOrSpec: '55 km sea-crossing system', source: 'HZMB Authority' },
  { id: 'br-akashi', name: 'Akashi Kaikyō Bridge', kind: 'bridge_tunnel', city: 'Kobe – Awaji', country: 'Japan', lat: 34.6175, lng: 135.0219, capacityOrSpec: '1,991 m main suspension span', source: 'JB Express' },
  { id: 'br-chenab', name: 'Chenab Arch Rail Bridge', kind: 'bridge_tunnel', city: 'Reasi, J&K', country: 'India', lat: 33.1511, lng: 74.8830, capacityOrSpec: '359 m high — world’s highest rail bridge', source: 'Indian Railways' },
  { id: 'br-padma', name: 'Padma Multipurpose Bridge', kind: 'bridge_tunnel', city: 'Mawa – Janjira', country: 'Bangladesh', lat: 23.4460, lng: 90.2640, capacityOrSpec: '6.15 km road-rail river crossing', source: 'BBA Bangladesh' },
  // IXP Hubs & Desalination Plants
  { id: 'ixp-decix', name: 'DE-CIX Frankfurt IXP', kind: 'ixp_desal', city: 'Frankfurt', country: 'Germany', lat: 50.1180, lng: 8.7180, capacityOrSpec: '17+ Tbps peak internet exchange', source: 'DE-CIX / PeeringDB' },
  { id: 'ixp-amsix', name: 'AMS-IX Amsterdam', kind: 'ixp_desal', city: 'Amsterdam', country: 'Netherlands', lat: 52.3540, lng: 4.9510, capacityOrSpec: '12+ Tbps peak European exchange', source: 'AMS-IX / PeeringDB' },
  { id: 'ixp-ashburn', name: 'Equinix Ashburn Cloud Alley', kind: 'ixp_desal', city: 'Ashburn, VA', country: 'United States', lat: 39.0160, lng: -77.4590, capacityOrSpec: 'Highest global data-center density', source: 'PeeringDB' },
  { id: 'des-rasalkhair', name: 'Ras Al-Khair Desalination Plant', kind: 'ixp_desal', city: 'Eastern Province', country: 'Saudi Arabia', lat: 27.4950, lng: 49.2550, capacityOrSpec: '1.03M m³/day potable water', source: 'SWCC Saudi Arabia' },
  { id: 'des-sorek', name: 'Sorek RO Desalination Plant', kind: 'ixp_desal', city: 'Rishon LeZion', country: 'Israel', lat: 31.9460, lng: 34.7330, capacityOrSpec: '624,000 m³/day reverse osmosis', source: 'Water Authority' },
  { id: 'des-taweelah', name: 'Taweelah Mega RO Desalination', kind: 'ixp_desal', city: 'Abu Dhabi', country: 'United Arab Emirates', lat: 24.7580, lng: 54.6850, capacityOrSpec: '909,200 m³/day (world’s largest RO)', source: 'EWEC UAE' },
];

export const GLOBAL_SUBMARINE_CABLES: SubmarineCableRoute[] = [
  {
    id: 'cab-smw5', name: 'SEA-ME-WE 5 (Europe – Middle East – Asia)', lengthKm: 20000, capacityTbps: '24 Tbps',
    path: [{ lat: 43.29, lng: 5.37 }, { lat: 37.50, lng: 15.08 }, { lat: 31.20, lng: 29.92 }, { lat: 12.60, lng: 43.35 }, { lat: 19.02, lng: 72.82 }, { lat: 6.93, lng: 79.84 }, { lat: 1.33, lng: 103.98 }],
    source: 'TeleGeography Submarine Cable Map',
  },
  {
    id: 'cab-marea', name: 'MAREA Transatlantic Cable', lengthKm: 6600, capacityTbps: '200 Tbps',
    path: [{ lat: 36.85, lng: -75.98 }, { lat: 41.00, lng: -45.00 }, { lat: 43.38, lng: -2.99 }],
    source: 'TeleGeography Submarine Cable Map',
  },
  {
    id: 'cab-faster', name: 'FASTER Trans-Pacific Cable', lengthKm: 9000, capacityTbps: '60 Tbps',
    path: [{ lat: 43.29, lng: -124.22 }, { lat: 42.50, lng: -165.00 }, { lat: 34.98, lng: 139.96 }],
    source: 'TeleGeography Submarine Cable Map',
  },
  {
    id: 'cab-ellalink', name: 'EllaLink (Europe – South America)', lengthKm: 6000, capacityTbps: '100 Tbps',
    path: [{ lat: 37.95, lng: -8.87 }, { lat: 17.00, lng: -25.00 }, { lat: -3.73, lng: -38.53 }],
    source: 'TeleGeography Submarine Cable Map',
  },
];

/* ============================================================================
 * 12. DIPLOMATIC & MULTILATERAL HEADQUARTERS (20 sites)
 * ========================================================================== */

export const GLOBAL_DIPLOMATIC_SITES: DiplomaticSite[] = [
  // UN & Multilateral
  { id: 'dip-un-ny', name: 'United Nations Headquarters', acronym: 'UN HQ', kind: 'un_multilateral', city: 'New York', country: 'United States', lat: 40.7489, lng: -73.9680, mandate: 'UN General Assembly & Security Council seat', source: 'UN.org' },
  { id: 'dip-un-geneva', name: 'Palais des Nations (UNOG)', acronym: 'UNOG', kind: 'un_multilateral', city: 'Geneva', country: 'Switzerland', lat: 46.2267, lng: 6.1404, mandate: 'UN Human Rights, Disarmament & Diplomacy', source: 'UN Geneva' },
  { id: 'dip-un-vienna', name: 'Vienna International Centre (UNOV / IAEA)', acronym: 'IAEA', kind: 'un_multilateral', city: 'Vienna', country: 'Austria', lat: 48.2347, lng: 16.4169, mandate: 'Nuclear safeguards (IAEA), CTBTO & UNODC', source: 'UN Vienna / IAEA' },
  { id: 'dip-un-nairobi', name: 'UN Office at Nairobi (UNEP / Habitat)', acronym: 'UNON', kind: 'un_multilateral', city: 'Nairobi', country: 'Kenya', lat: -1.2333, lng: 36.8178, mandate: 'Global environment & human settlements HQ', source: 'UNON' },
  { id: 'dip-icj', name: 'International Court of Justice (Peace Palace)', acronym: 'ICJ', kind: 'un_multilateral', city: 'The Hague', country: 'Netherlands', lat: 52.0866, lng: 4.2956, mandate: 'Principal judicial organ of the United Nations', source: 'ICJ-CIJ.org' },
  { id: 'dip-who', name: 'World Health Organization HQ', acronym: 'WHO', kind: 'un_multilateral', city: 'Geneva', country: 'Switzerland', lat: 46.2333, lng: 6.1342, mandate: 'Global public health coordination', source: 'WHO.int' },
  { id: 'dip-wto', name: 'World Trade Organization HQ', acronym: 'WTO', kind: 'un_multilateral', city: 'Geneva', country: 'Switzerland', lat: 46.2242, lng: 6.1494, mandate: 'Multilateral trade rules & dispute settlement', source: 'WTO.org' },
  { id: 'dip-imf', name: 'IMF & World Bank Headquarters', acronym: 'IMF/WB', kind: 'un_multilateral', city: 'Washington, D.C.', country: 'United States', lat: 38.8989, lng: -77.0443, mandate: 'Bretton Woods global financial institutions', source: 'IMF / World Bank' },
  { id: 'dip-unesco', name: 'UNESCO Headquarters', acronym: 'UNESCO', kind: 'un_multilateral', city: 'Paris', country: 'France', lat: 48.8499, lng: 2.3061, mandate: 'Education, science & cultural heritage', source: 'UNESCO.org' },
  { id: 'dip-fao', name: 'FAO Headquarters', acronym: 'FAO', kind: 'un_multilateral', city: 'Rome', country: 'Italy', lat: 41.8825, lng: 12.4883, mandate: 'Global food security & agriculture data', source: 'FAO.org' },
  // Regional & Security Alliances
  { id: 'dip-nato', name: 'NATO Headquarters', acronym: 'NATO', kind: 'regional_security', city: 'Brussels', country: 'Belgium', lat: 50.8796, lng: 4.4281, mandate: 'North Atlantic collective defense alliance', source: 'NATO.int' },
  { id: 'dip-eu-comm', name: 'European Commission (Berlaymont)', acronym: 'EU', kind: 'regional_security', city: 'Brussels', country: 'Belgium', lat: 50.8437, lng: 4.3826, mandate: 'Executive branch of the European Union', source: 'EC.Europa.eu' },
  { id: 'dip-eu-parl', name: 'European Parliament', acronym: 'EP', kind: 'regional_security', city: 'Strasbourg', country: 'France', lat: 48.5975, lng: 7.7689, mandate: 'Legislative seat of the European Union', source: 'Europarl' },
  { id: 'dip-au', name: 'African Union Headquarters', acronym: 'AU', kind: 'regional_security', city: 'Addis Ababa', country: 'Ethiopia', lat: 8.9990, lng: 38.7422, mandate: 'Continental union of 55 African states', source: 'AU.int' },
  { id: 'dip-asean', name: 'ASEAN Secretariat', acronym: 'ASEAN', kind: 'regional_security', city: 'Jakarta', country: 'Indonesia', lat: -6.2392, lng: 106.7989, mandate: '10-member Southeast Asian economic & security bloc', source: 'ASEAN.org' },
  { id: 'dip-sco', name: 'Shanghai Cooperation Organisation', acronym: 'SCO', kind: 'regional_security', city: 'Beijing', country: 'China', lat: 39.9142, lng: 116.4375, mandate: 'Eurasian political, economic & security secretariat', source: 'sectsco.org' },
  { id: 'dip-ndb', name: 'New Development Bank (BRICS)', acronym: 'NDB', kind: 'regional_security', city: 'Shanghai', country: 'China', lat: 31.1867, lng: 121.4840, mandate: 'Multilateral development bank of BRICS nations', source: 'NDB.int' },
  { id: 'dip-gcc', name: 'Gulf Cooperation Council HQ', acronym: 'GCC', kind: 'regional_security', city: 'Riyadh', country: 'Saudi Arabia', lat: 24.6961, lng: 46.6317, mandate: 'Arabian Peninsula regional political & economic union', source: 'GCC-SG.org' },
  { id: 'dip-saarc', name: 'SAARC Secretariat', acronym: 'SAARC', kind: 'regional_security', city: 'Kathmandu', country: 'Nepal', lat: 27.7172, lng: 85.3140, mandate: 'South Asian Association for Regional Cooperation', source: 'SAARC-SEC.org' },
  { id: 'dip-commonwealth', name: 'Commonwealth Secretariat', acronym: 'CW', kind: 'regional_security', city: 'London', country: 'United Kingdom', lat: 51.5050, lng: -0.1361, mandate: 'Association of 56 member nations', source: 'thecommonwealth.org' },
];

/* ============================================================================
 * 13. INDUSTRIAL, SEMICONDUCTOR, AEROSPACE & TECH SITES (18 sites)
 * ========================================================================== */

export const GLOBAL_INDUSTRIAL_SITES: IndustrialTechSite[] = [
  // Semiconductor Fabs & Equipment
  { id: 'fac-tsmc-18', name: 'TSMC Fab 18 (3nm/5nm Mega-Fab)', kind: 'semiconductor', city: 'Tainan', country: 'Taiwan', lat: 23.1120, lng: 120.2780, specialty: 'Leading-edge logic foundry (3nm / 5nm)', source: 'TSMC Public Reports' },
  { id: 'fac-tsmc-hq', name: 'TSMC Hsinchu Science Park', kind: 'semiconductor', city: 'Hsinchu', country: 'Taiwan', lat: 24.7783, lng: 121.0080, specialty: 'Global foundry R&D & advanced fabs', source: 'Hsinchu Science Park' },
  { id: 'fac-asml', name: 'ASML Veldhoven Headquarters', kind: 'semiconductor', city: 'Veldhoven', country: 'Netherlands', lat: 51.4061, lng: 5.4203, specialty: 'Sole global EUV lithography supplier', source: 'ASML Annual Report' },
  { id: 'fac-samsung-pyeong', name: 'Samsung Pyeongtaek Campus', kind: 'semiconductor', city: 'Pyeongtaek', country: 'South Korea', lat: 37.0580, lng: 127.0560, specialty: 'World’s largest memory & foundry campus', source: 'Samsung Electronics' },
  { id: 'fac-intel-az', name: 'Intel Ocotillo Campus (Fabs 52/62)', kind: 'semiconductor', city: 'Chandler, AZ', country: 'United States', lat: 33.2430, lng: -111.8690, specialty: 'Leading-edge US semiconductor fabrication', source: 'Intel Corp' },
  { id: 'fac-smic', name: 'SMIC Zhangjiang Campus', kind: 'semiconductor', city: 'Shanghai', country: 'China', lat: 31.2010, lng: 121.5940, specialty: 'China’s largest contract wafer foundry', source: 'SMIC Public Filings' },
  // Aerospace
  { id: 'fac-airbus-tls', name: 'Airbus Toulouse Final Assembly', kind: 'aerospace', city: 'Toulouse', country: 'France', lat: 43.6290, lng: 1.3638, specialty: 'A320 / A330 / A350 civil aircraft assembly', source: 'Airbus SE' },
  { id: 'fac-boeing-pae', name: 'Boeing Everett Widebody Factory', kind: 'aerospace', city: 'Everett, WA', country: 'United States', lat: 47.9260, lng: -122.2720, specialty: 'World’s largest building by volume (767/777)', source: 'Boeing Co.' },
  { id: 'fac-embraer', name: 'Embraer São José dos Campos', kind: 'aerospace', city: 'São José dos Campos', country: 'Brazil', lat: -23.2289, lng: -45.8628, specialty: 'Commercial & regional jet production', source: 'Embraer' },
  { id: 'fac-hal-blr', name: 'HAL Bengaluru Aerospace Complex', kind: 'aerospace', city: 'Bengaluru', country: 'India', lat: 12.9500, lng: 77.6680, specialty: 'Fixed-wing, helicopter & avionics hub', source: 'HAL India' },
  // Tech, EV & Mega-Logistics
  { id: 'fac-sv', name: 'Silicon Valley Tech Corridor', kind: 'manufacturing_logistics', city: 'San Jose / Palo Alto', country: 'United States', lat: 37.3861, lng: -122.0839, specialty: 'Global AI, software & chip design cluster', source: 'US Census / Open Data' },
  { id: 'fac-shenzhen', name: 'Shenzhen Hardware & Tech Belt', kind: 'manufacturing_logistics', city: 'Shenzhen', country: 'China', lat: 22.5431, lng: 114.0579, specialty: 'Global electronics prototyping & telecom HQ', source: 'GBA Public Data' },
  { id: 'fac-blr-ec', name: 'Bengaluru Electronics City', kind: 'manufacturing_logistics', city: 'Bengaluru', country: 'India', lat: 12.8452, lng: 77.6602, specialty: 'Asia’s largest IT/engineering R&D park', source: 'KIADB India' },
  { id: 'fac-foxconn-zz', name: 'Foxconn Zhengzhou Airport Zone', kind: 'manufacturing_logistics', city: 'Zhengzhou', country: 'China', lat: 34.5310, lng: 113.8400, specialty: 'High-volume consumer electronics assembly', source: 'Open Industry Data' },
  { id: 'fac-tesla-sh', name: 'Tesla Gigafactory Shanghai', kind: 'manufacturing_logistics', city: 'Lingang, Shanghai', country: 'China', lat: 30.8740, lng: 121.7730, specialty: 'Largest EV export assembly hub (~950k/yr)', source: 'Public Filings' },
  { id: 'fac-tesla-tx', name: 'Tesla Gigafactory Texas', kind: 'manufacturing_logistics', city: 'Austin, TX', country: 'United States', lat: 30.2223, lng: -97.6171, specialty: 'EV & battery-pack manufacturing plant', source: 'Public Filings' },
  { id: 'fac-jafza', name: 'Jebel Ali Free Zone (JAFZA)', kind: 'manufacturing_logistics', city: 'Dubai', country: 'United Arab Emirates', lat: 24.9857, lng: 55.0913, specialty: 'Middle East’s premier sea–air logistics zone', source: 'DP World' },
  { id: 'fac-hyundai-ulsan', name: 'Hyundai Ulsan Auto Complex', kind: 'manufacturing_logistics', city: 'Ulsan', country: 'South Korea', lat: 35.5450, lng: 129.3830, specialty: 'World’s largest integrated auto plant', source: 'Hyundai Motor Group' },
];

/* ============================================================================
 * 14. CHANGE DETECTION BENCHMARKS (14 multi-date satellite sites)
 * ========================================================================== */

export const GLOBAL_CHANGE_DETECTION_SITES: ChangeDetectionBenchmark[] = [
  // Coastal Reclamation
  { id: 'chg-maasvlakte2', name: 'Maasvlakte II Port Reclamation', kind: 'coastal_reclamation', country: 'Netherlands', lat: 51.9580, lng: 4.0000, baselineYear: '2008', comparisonYear: '2025', observedChange: '+2,000 ha reclaimed deep-water container terminal', source: 'Copernicus Sentinel-2 / Landsat' },
  { id: 'chg-tuas', name: 'Tuas Mega-Port Reclamation', kind: 'coastal_reclamation', country: 'Singapore', lat: 1.2720, lng: 103.6270, baselineYear: '2015', comparisonYear: '2025', observedChange: 'Multi-finger automated container berths added', source: 'Sentinel-2 / MPA Singapore' },
  { id: 'chg-palm', name: 'Palm Jumeirah & Dubai Coastline', kind: 'coastal_reclamation', country: 'United Arab Emirates', lat: 25.1124, lng: 55.1390, baselineYear: '2001', comparisonYear: '2025', observedChange: '+520 km artificial coastline expansion', source: 'NASA Earth Observatory' },
  { id: 'chg-suez-exp', name: 'Suez Canal 2015 Parallel Channel', kind: 'coastal_reclamation', country: 'Egypt', lat: 30.6500, lng: 32.3380, baselineYear: '2014', comparisonYear: '2025', observedChange: '35 km parallel shipping channel + widening', source: 'Sentinel-2 / SCA' },
  { id: 'chg-hkg-3r', name: 'Hong Kong Airport Third Runway', kind: 'coastal_reclamation', country: 'Hong Kong', lat: 22.3230, lng: 113.9080, baselineYear: '2016', comparisonYear: '2025', observedChange: '+650 ha offshore runway reclamation platform', source: 'Sentinel-2 / HKAA' },
  // Hydrological & Environmental Shifts
  { id: 'chg-aral', name: 'Aral Sea Desiccation Zone', kind: 'hydro_environmental', country: 'Kazakhstan / Uzbekistan', lat: 45.1000, lng: 59.5000, baselineYear: '1984', comparisonYear: '2025', observedChange: '~90% surface-area loss since 1960s diversions', source: 'NASA Landsat Time-Lapse' },
  { id: 'chg-mead', name: 'Lake Mead Shoreline Contraction', kind: 'hydro_environmental', country: 'United States', lat: 36.1200, lng: -114.4300, baselineYear: '2000', comparisonYear: '2025', observedChange: 'Major elevation drawdown ("bathtub ring")', source: 'NASA Earth Observatory / USBR' },
  { id: 'chg-tgd-res', name: 'Three Gorges Reservoir Impoundment', kind: 'hydro_environmental', country: 'China', lat: 30.8800, lng: 110.7500, baselineYear: '2000', comparisonYear: '2025', observedChange: 'Water level raised ~110 m along 600 km gorge', source: 'USGS Landsat Archive' },
  { id: 'chg-dead-sea', name: 'Dead Sea Sinkhole & Shoreline Retreat', kind: 'hydro_environmental', country: 'Jordan / Israel', lat: 31.4200, lng: 35.4800, baselineYear: '1984', comparisonYear: '2025', observedChange: 'Surface falling >1 m/year; southern evaporation', source: 'ESA Sentinel-2 / Landsat' },
  // Urban & Mega-Projects
  { id: 'chg-cairo-nac', name: 'New Administrative Capital', kind: 'urban_mega', country: 'Egypt', lat: 30.0131, lng: 31.7495, baselineYear: '2016', comparisonYear: '2025', observedChange: 'New grid city & Iconic Tower in desert east of Cairo', source: 'Sentinel-2 / NASA' },
  { id: 'chg-nusantara', name: 'Nusantara Capital Footprint', kind: 'urban_mega', country: 'Indonesia', lat: -0.9730, lng: 116.7080, baselineYear: '2021', comparisonYear: '2025', observedChange: 'Cleared arterial axes & government core in East Kalimantan', source: 'Sentinel-2 / BIG Indonesia' },
  { id: 'chg-panama-neo', name: 'Panama Neo-Panamax Lock Basins', kind: 'urban_mega', country: 'Panama', lat: 9.2680, lng: -79.9140, baselineYear: '2007', comparisonYear: '2025', observedChange: 'Third set of locks doubling vessel tonnage capacity', source: 'Landsat / ACP' },
  { id: 'chg-daxing', name: 'Beijing Daxing Airport Footprint', kind: 'urban_mega', country: 'China', lat: 39.5098, lng: 116.4105, baselineYear: '2014', comparisonYear: '2025', observedChange: '47 km² multi-runway hub replacing farmland', source: 'Sentinel-2' },
  { id: 'chg-hulhumale', name: 'Hulhumalé Island Reclamation', kind: 'urban_mega', country: 'Maldives', lat: 4.2150, lng: 73.5400, baselineYear: '2004', comparisonYear: '2025', observedChange: 'Artificial urban island elevated ~2 m MSL', source: 'NASA Earth Observatory' },
];
