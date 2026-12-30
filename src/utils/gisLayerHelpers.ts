import {
  GIS_LAYER_DEFINITIONS,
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
  type UnifiedGisSearchItem,
} from '../data/gisFeatureCatalog';
import { WORLD_COUNTRIES } from '../data/worldCountries';
import { WORLD_RAIL_STATIONS, RAIL_TYPE_BY_ID } from '../data/globalAllRailTypes';
import { WORLD_AIRLINE_HUBS, AIRLINE_TYPE_BY_ID } from '../data/globalAllAirlineTypes';

export function getAllSubLayerIds(): string[] {
  return GIS_LAYER_DEFINITIONS.flatMap((layer) => layer.subLayers.map((sub) => sub.id));
}

export function getDefaultActiveGisLayers(): string[] {
  return [
    'sat_base',
    'admin_country',
    'admin_state',
    'terrain_elev',
    'roads_net',
    'rail_net',
    'airports',
    'maritime_ports',
    'shipping_lanes',
    'infra_public',
    'energy_grid',
    'rivers_water',
    'dams_reservoirs',
    'diplomatic',
    'facilities',
    'change_detect',
  ];
}

const DEFAULT_OFF_SUB_LAYERS = new Set([
  'rail_orm_maxspeed',
  'rail_orm_electrification',
  'rail_orm_gauge',
  'rail_orm_signals',
]);

export function getDefaultActiveSubLayers(): string[] {
  // Enable all core sub-layers by default; optional specialty overlays start unchecked so map stays legible
  return getAllSubLayerIds().filter((id) => !DEFAULT_OFF_SUB_LAYERS.has(id));
}

export function getSubLayerIdsForParent(parentLayerId: string): string[] {
  const def = GIS_LAYER_DEFINITIONS.find((l) => l.id === parentLayerId);
  return def ? def.subLayers.map((s) => s.id) : [];
}

export function isSubLayerVisible(
  activeGisLayers: string[],
  activeSubLayers: string[],
  parentLayerId: string,
  subLayerId: string
): boolean {
  return activeGisLayers.includes(parentLayerId) && activeSubLayers.includes(subLayerId);
}

export function toggleSubLayerState(
  activeGisLayers: string[],
  activeSubLayers: string[],
  subLayerId: string
): { activeGisLayers: string[]; activeSubLayers: string[] } {
  const parent = GIS_LAYER_DEFINITIONS.find((l) => l.subLayers.some((s) => s.id === subLayerId));
  const isOn = activeSubLayers.includes(subLayerId);
  const nextSub = isOn ? activeSubLayers.filter((id) => id !== subLayerId) : [...activeSubLayers, subLayerId];

  if (!parent) {
    return { activeGisLayers, activeSubLayers: nextSub };
  }

  const parentSubs = parent.subLayers.map((s) => s.id);
  const anySubOn = parentSubs.some((id) => nextSub.includes(id));

  let nextLayers = activeGisLayers;
  if (!isOn && !activeGisLayers.includes(parent.id)) {
    nextLayers = [...activeGisLayers, parent.id];
  } else if (isOn && !anySubOn && activeGisLayers.includes(parent.id)) {
    nextLayers = activeGisLayers.filter((id) => id !== parent.id);
  }

  return { activeGisLayers: nextLayers, activeSubLayers: nextSub };
}

export function toggleParentLayerState(
  activeGisLayers: string[],
  activeSubLayers: string[],
  parentLayerId: string
): { activeGisLayers: string[]; activeSubLayers: string[] } {
  const turningOn = !activeGisLayers.includes(parentLayerId);
  const nextLayers = turningOn
    ? [...activeGisLayers, parentLayerId]
    : activeGisLayers.filter((id) => id !== parentLayerId);

  const childIds = getSubLayerIdsForParent(parentLayerId);
  let nextSub = activeSubLayers;
  if (turningOn && childIds.length > 0) {
    // Turning parent ON ensures at least all its sub-layers are enabled if none were on
    const anyOn = childIds.some((id) => activeSubLayers.includes(id));
    if (!anyOn) {
      nextSub = Array.from(new Set([...activeSubLayers, ...childIds]));
    }
  }
  return { activeGisLayers: nextLayers, activeSubLayers: nextSub };
}

function getMidpoint(path: Array<{ lat: number; lng: number }>): { lat: number; lng: number } {
  if (path.length === 0) return { lat: 0, lng: 0 };
  return path[Math.floor(path.length / 2)] || path[0];
}

let cachedAllItems: UnifiedGisSearchItem[] | null = null;

export function buildAllGisSearchItems(): UnifiedGisSearchItem[] {
  if (cachedAllItems) return cachedAllItems;

  const items: UnifiedGisSearchItem[] = [];

  // Rivers & Canals
  for (const r of GLOBAL_STRATEGIC_RIVERS) {
    const mid = getMidpoint(r.path);
    items.push({
      id: r.id,
      layerId: 'rivers_water',
      subLayerId: r.kind === 'canal' ? 'water_canals' : 'water_rivers',
      category: r.kind === 'canal' ? 'Strategic Canal' : 'River',
      name: r.name,
      secondaryLabel: `${r.basin} · ${r.lengthKm.toLocaleString()} km`,
      lat: mid.lat,
      lng: mid.lng,
      attributes: [
        { label: 'Length', value: `${r.lengthKm.toLocaleString()} km` },
        { label: 'Drainage Basin', value: r.basin },
        { label: 'Riparian States', value: r.countries.join(', ') },
        { label: 'Significance', value: r.significance },
      ],
      source: r.source,
    });
  }

  // Lakes & Inland Seas
  for (const l of GLOBAL_MAJOR_LAKES) {
    items.push({
      id: l.id,
      layerId: 'rivers_water',
      subLayerId: 'water_lakes',
      category: l.kind === 'inland_sea' ? 'Inland Sea' : 'Lake',
      name: l.name,
      secondaryLabel: `${l.areaKm2.toLocaleString()} km² · ${l.countries.join(', ')}`,
      lat: l.lat,
      lng: l.lng,
      attributes: [
        { label: 'Surface Area', value: `${l.areaKm2.toLocaleString()} km²` },
        { label: 'Max Depth', value: `${l.maxDepthM.toLocaleString()} m` },
        { label: 'Basin Countries', value: l.countries.join(', ') },
        { label: 'Significance', value: l.significance },
      ],
      source: l.source,
    });
  }

  // Airports
  for (const a of GLOBAL_STRATEGIC_AIRPORTS) {
    const subLayerId =
      a.type === 'Cargo Super-Hub'
        ? 'air_cargo'
        : a.type === 'Strategic Gateway'
        ? 'air_gateway'
        : 'air_major';
    items.push({
      id: a.id,
      layerId: 'airports',
      subLayerId,
      category: 'Airport',
      name: a.name,
      secondaryLabel: `${a.iata} / ${a.icao} · ${a.city}, ${a.country}`,
      lat: a.lat,
      lng: a.lng,
      attributes: [
        { label: 'IATA / ICAO', value: `${a.iata} / ${a.icao}` },
        { label: 'City & Country', value: `${a.city}, ${a.country}` },
        { label: 'Elevation', value: `${a.elevationFt} ft (${Math.round(a.elevationFt * 0.3048)} m)` },
        { label: 'Runways', value: `${a.runwayCount} operational` },
        { label: 'Classification', value: a.type },
      ],
      source: a.source,
    });
  }

  // Seaports
  for (const p of GLOBAL_STRATEGIC_SEAPORTS) {
    const subLayerId =
      p.category === 'Liquid Bulk / LNG'
        ? 'port_bulk_lng'
        : p.category === 'Strategic Chokepoint Port'
        ? 'port_chokepoint'
        : 'port_container';
    items.push({
      id: p.id,
      layerId: 'maritime_ports',
      subLayerId,
      category: 'Seaport',
      name: p.name,
      secondaryLabel: `${p.unlocode} · ${p.city}, ${p.country}`,
      lat: p.lat,
      lng: p.lng,
      attributes: [
        { label: 'UN/LOCODE', value: p.unlocode },
        { label: 'Annual Volume', value: `${p.annualTeuMillions}M TEU` },
        { label: 'Classification', value: p.category },
        { label: 'Location', value: `${p.city}, ${p.country}` },
      ],
      source: p.source,
    });
  }

  // Maritime Chokepoints
  for (const c of GLOBAL_MARITIME_CHOKEPOINTS) {
    items.push({
      id: c.id,
      layerId: 'shipping_lanes',
      subLayerId: 'ship_chokepoints',
      category: 'Maritime Chokepoint',
      name: c.name,
      secondaryLabel: `${c.region} · ${c.widthKm}`,
      lat: c.lat,
      lng: c.lng,
      attributes: [
        { label: 'Region', value: c.region },
        { label: 'Channel Width', value: c.widthKm },
        { label: 'Daily Flow', value: c.dailyFlow },
        { label: 'Significance', value: c.significance },
      ],
      source: c.source,
    });
  }

  // Energy Sites
  for (const e of GLOBAL_ENERGY_SITES) {
    const subLayerId =
      e.type === 'Nuclear Generation'
        ? 'energy_nuclear'
        : e.type === 'LNG Liquefaction / Import'
        ? 'energy_lng'
        : e.type === 'Refinery & Petrochemical'
        ? 'energy_refinery'
        : e.type === 'Renewable Mega-Park'
        ? 'energy_renewables'
        : 'energy_pipelines';
    items.push({
      id: e.id,
      layerId: 'energy_grid',
      subLayerId,
      category: 'Energy Site',
      name: e.name,
      secondaryLabel: `${e.type} · ${e.country}`,
      lat: e.lat,
      lng: e.lng,
      attributes: [
        { label: 'Facility Type', value: e.type },
        { label: 'Capacity / Output', value: e.capacity },
        { label: 'Country', value: e.country },
      ],
      source: e.source,
    });
  }

  // Pipelines
  for (const pl of GLOBAL_STRATEGIC_PIPELINES) {
    const mid = getMidpoint(pl.path);
    items.push({
      id: pl.id,
      layerId: 'energy_grid',
      subLayerId: 'energy_pipelines',
      category: 'Strategic Pipeline',
      name: pl.name,
      secondaryLabel: `${pl.commodity} · ${pl.lengthKm.toLocaleString()} km`,
      lat: mid.lat,
      lng: mid.lng,
      attributes: [
        { label: 'Commodity', value: pl.commodity },
        { label: 'Length', value: `${pl.lengthKm.toLocaleString()} km` },
        { label: 'Capacity', value: pl.capacity },
        { label: 'Countries', value: pl.countries.join(', ') },
      ],
      source: pl.source,
    });
  }

  // Dams & Barriers
  for (const d of GLOBAL_STRATEGIC_DAMS) {
    const subLayerId =
      d.category === 'mega_hydro'
        ? 'dam_mega_hydro'
        : d.category === 'coastal_barrier'
        ? 'dam_barriers'
        : 'dam_water_storage';
    items.push({
      id: d.id,
      layerId: 'dams_reservoirs',
      subLayerId,
      category: d.category === 'coastal_barrier' ? 'Storm Barrier' : 'Dam & Reservoir',
      name: d.name,
      secondaryLabel: `${d.river} · ${d.country}`,
      lat: d.lat,
      lng: d.lng,
      attributes: [
        { label: 'River / Sea', value: d.river },
        { label: 'Installed Capacity', value: d.installedCapacityMw > 0 ? `${d.installedCapacityMw.toLocaleString()} MW` : 'Coastal Barrier' },
        { label: 'Reservoir Volume', value: `${d.reservoirVolumeKm3} km³` },
        { label: 'Country', value: d.country },
      ],
      source: d.source,
    });
  }

  // Highway Corridors
  for (const h of GLOBAL_HIGHWAY_CORRIDORS) {
    const mid = getMidpoint(h.path);
    items.push({
      id: h.id,
      layerId: 'roads_net',
      subLayerId: 'roads_corridors',
      category: 'Highway Corridor',
      name: h.name,
      secondaryLabel: `${h.region} · ${h.lengthKm.toLocaleString()} km`,
      lat: mid.lat,
      lng: mid.lng,
      attributes: [
        { label: 'Region', value: h.region },
        { label: 'Length', value: `${h.lengthKm.toLocaleString()} km` },
        { label: 'Countries', value: h.countries.join(', ') },
      ],
      source: h.source,
    });
  }

  // Terrain Features
  for (const t of GLOBAL_TERRAIN_FEATURES) {
    const subLayerId =
      t.kind === 'peak' ? 'terrain_peaks' : t.kind === 'pass' ? 'terrain_passes' : 'terrain_trenches';
    items.push({
      id: t.id,
      layerId: 'terrain_elev',
      subLayerId,
      category: t.kind === 'peak' ? 'Mountain Peak' : t.kind === 'pass' ? 'Mountain Pass' : 'Ocean Trench',
      name: t.name,
      secondaryLabel: `${t.range} · ${t.elevationM.toLocaleString()} m`,
      lat: t.lat,
      lng: t.lng,
      attributes: [
        { label: 'Elevation / Depth', value: `${t.elevationM.toLocaleString()} m` },
        { label: 'Range / Basin', value: t.range },
        { label: 'Location', value: t.country },
        { label: 'Significance', value: t.significance },
      ],
      source: t.source,
    });
  }

  // All 250 World Countries & Territories (complete global coverage)
  for (const c of WORLD_COUNTRIES) {
    items.push({
      id: `country-${c.iso3}`,
      layerId: 'admin_country',
      subLayerId: 'admin_country_all_nations',
      category: 'Country Dossier',
      name: `${c.flag ? `${c.flag} ` : ''}${c.name}`,
      secondaryLabel: `${c.iso3} · ${c.subregion || c.region || 'Global'}${c.capital ? ` · ${c.capital}` : ''}`,
      lat: c.lat,
      lng: c.lng,
      attributes: [
        { label: 'Official Name', value: c.officialName },
        { label: 'ISO Codes', value: `${c.iso2} / ${c.iso3}${c.ccn3 ? ` / ${c.ccn3}` : ''}` },
        { label: 'Capital', value: c.capital || '—' },
        { label: 'Region', value: `${c.region}${c.subregion ? ` · ${c.subregion}` : ''}` },
        { label: 'Area', value: c.areaKm2 > 0 ? `${c.areaKm2.toLocaleString()} km²` : '—' },
        { label: 'Status', value: c.independent ? (c.unMember ? 'Independent · UN Member' : 'Independent State') : 'Territory / Dependency' },
        { label: 'Income Level', value: c.incomeLevel || '—' },
        { label: 'Languages', value: c.languages.slice(0, 4).join(', ') || '—' },
        { label: 'Currencies', value: c.currencies.slice(0, 3).join(', ') || '—' },
        { label: 'Dial Code', value: c.dialCodes.join(', ') || '—' },
        { label: 'Borders', value: c.borders.length > 0 ? c.borders.join(', ') : (c.landlocked ? 'None' : 'Island / Maritime') },
      ],
      source: 'mledoze/countries + World Bank Open Data API',
    });

    if (c.capital && c.capitalLat !== null && c.capitalLng !== null) {
      items.push({
        id: `cap-${c.iso3}`,
        layerId: 'admin_country',
        subLayerId: 'admin_country_capitals',
        category: 'National Capital',
        name: `${c.capital} (${c.iso2})`,
        secondaryLabel: `Capital of ${c.name}`,
        lat: c.capitalLat,
        lng: c.capitalLng,
        attributes: [
          { label: 'Country', value: `${c.flag ? `${c.flag} ` : ''}${c.name}` },
          { label: 'Official Name', value: c.officialName },
          { label: 'Coordinates', value: `${c.capitalLat.toFixed(3)}°, ${c.capitalLng.toFixed(3)}°` },
          { label: 'Region', value: c.subregion || c.region },
        ],
        source: 'World Bank Open Data API',
      });
    }
  }

  // Admin Tri-Points & Sub-National Capitals
  for (const a of GLOBAL_ADMIN_POINTS) {
    items.push({
      id: a.id,
      layerId: a.kind === 'tripoint' ? 'admin_country' : 'admin_state',
      subLayerId: a.kind === 'tripoint' ? 'admin_country_tripoints' : 'admin_state_capitals',
      category: a.kind === 'tripoint' ? 'Border Tri-Point' : 'State Capital',
      name: a.name,
      secondaryLabel: `${a.region} · ${a.countries.join(', ')}`,
      lat: a.lat,
      lng: a.lng,
      attributes: [
        { label: 'Region', value: a.region },
        { label: 'Countries', value: a.countries.join(', ') },
        { label: 'Significance', value: a.significance },
      ],
      source: a.source,
    });
  }

  // Rail Hubs
  for (const rh of GLOBAL_RAIL_HUBS) {
    items.push({
      id: rh.id,
      layerId: 'rail_net',
      subLayerId: 'rail_hubs',
      category: 'Rail Hub',
      name: rh.name,
      secondaryLabel: `${rh.city}, ${rh.country}`,
      lat: rh.lat,
      lng: rh.lng,
      attributes: [
        { label: 'City & Country', value: `${rh.city}, ${rh.country}` },
        { label: 'Strategic Role', value: rh.role },
      ],
      source: rh.source,
    });
  }

  // World Rail Stations (all 10 rail types: HSR, diesel, freight, metro, tram, commuter, monorail, heritage/steam, rack/funicular, maglev)
  for (const st of WORLD_RAIL_STATIONS) {
    const primaryCat = RAIL_TYPE_BY_ID[st.primaryType];
    const typeLabels = st.railTypes.map((t) => RAIL_TYPE_BY_ID[t]?.shortLabel || t).join(' · ');
    items.push({
      id: `wrs-${st.id}`,
      layerId: 'rail_net',
      subLayerId: 'rail_stations_all_types',
      category: st.liveFeed ? `Live Rail Station (${primaryCat.shortLabel})` : `Rail Station (${primaryCat.shortLabel})`,
      name: `${st.name} (${st.code})`,
      secondaryLabel: `${st.city}, ${st.country} · ${typeLabels}`,
      lat: st.lat,
      lng: st.lng,
      attributes: [
        { label: 'Operator', value: st.operator },
        { label: 'Rail Types', value: typeLabels },
        { label: 'Traction', value: st.traction },
        { label: 'Gauges', value: st.gauges },
        { label: 'Platforms', value: String(st.platforms) },
        { label: 'Timings', value: st.liveFeed ? `LIVE (${st.liveFeed.providerLabel})` : 'Reference Timetable' },
      ],
      source: st.liveFeed ? `${st.liveFeed.providerLabel} + Official Operator` : `${st.operator} Reference Timetable`,
    });
  }

  // World Airline Hubs (all 10 aviation types: mainline, ultra-LH, LCC, cargo, regional, bizjet, heliport, seaplane/STOL, military/state, GA/training)
  for (const hub of WORLD_AIRLINE_HUBS) {
    const primaryCat = AIRLINE_TYPE_BY_ID[hub.primaryType];
    const typeLabels = hub.airlineTypes.map((t) => AIRLINE_TYPE_BY_ID[t]?.shortLabel || t).join(' · ');
    const subLayerId =
      hub.primaryType === 'cargo_freighter'
        ? 'air_cargo'
        : hub.primaryType === 'seaplane_bush' || hub.primaryType === 'helicopter_evtol' || hub.primaryType === 'military_state'
        ? 'air_gateway'
        : 'air_major';
    items.push({
      id: `wah-${hub.id}`,
      layerId: 'airports',
      subLayerId,
      category: `Live Airline Hub (${primaryCat.shortLabel})`,
      name: `${hub.name} (${hub.iata !== '—' ? `${hub.iata}/` : ''}${hub.icao})`,
      secondaryLabel: `${hub.city}, ${hub.country} · ${hub.primaryAirline} · ${typeLabels}`,
      lat: hub.lat,
      lng: hub.lng,
      attributes: [
        { label: 'Primary Airlines', value: hub.primaryAirline },
        { label: 'Aviation Types', value: typeLabels },
        { label: 'Runways / Pad', value: hub.runways },
        { label: 'Operator', value: hub.operator },
        { label: 'Live Feed', value: 'ADSB.lol Live Radar + NOAA METAR + Ref Schedules' },
      ],
      source: 'ADSB.lol + ADSBDB + NOAA Aviation Weather',
    });
  }

  // Critical Infrastructure + Subsea Cables
  for (const ci of GLOBAL_CRITICAL_INFRA) {
    const subLayerId =
      ci.kind === 'cable_landing'
        ? 'infra_cables'
        : ci.kind === 'spaceport'
        ? 'infra_spaceports'
        : ci.kind === 'bridge_tunnel'
        ? 'infra_bridges'
        : 'infra_ixp_desal';
    items.push({
      id: ci.id,
      layerId: 'infra_public',
      subLayerId,
      category:
        ci.kind === 'cable_landing'
          ? 'Subsea Cable CLS'
          : ci.kind === 'spaceport'
          ? 'Spaceport'
          : ci.kind === 'bridge_tunnel'
          ? 'Bridge / Tunnel'
          : 'IXP / Desalination',
      name: ci.name,
      secondaryLabel: `${ci.city}, ${ci.country}`,
      lat: ci.lat,
      lng: ci.lng,
      attributes: [
        { label: 'Location', value: `${ci.city}, ${ci.country}` },
        { label: 'Specification', value: ci.capacityOrSpec },
      ],
      source: ci.source,
    });
  }
  for (const cab of GLOBAL_SUBMARINE_CABLES) {
    const mid = getMidpoint(cab.path);
    items.push({
      id: cab.id,
      layerId: 'infra_public',
      subLayerId: 'infra_cables',
      category: 'Subsea Fiber Cable',
      name: cab.name,
      secondaryLabel: `${cab.lengthKm.toLocaleString()} km · ${cab.capacityTbps}`,
      lat: mid.lat,
      lng: mid.lng,
      attributes: [
        { label: 'Length', value: `${cab.lengthKm.toLocaleString()} km` },
        { label: 'Design Capacity', value: cab.capacityTbps },
      ],
      source: cab.source,
    });
  }

  // Diplomatic & Multilateral
  for (const d of GLOBAL_DIPLOMATIC_SITES) {
    items.push({
      id: d.id,
      layerId: 'diplomatic',
      subLayerId: d.kind === 'un_multilateral' ? 'dip_un_intl' : 'dip_regional',
      category: 'Diplomatic HQ',
      name: d.name,
      secondaryLabel: `${d.acronym} · ${d.city}, ${d.country}`,
      lat: d.lat,
      lng: d.lng,
      attributes: [
        { label: 'Acronym', value: d.acronym },
        { label: 'Location', value: `${d.city}, ${d.country}` },
        { label: 'Mandate', value: d.mandate },
      ],
      source: d.source,
    });
  }

  // Industrial & Tech Sites
  for (const f of GLOBAL_INDUSTRIAL_SITES) {
    const subLayerId =
      f.kind === 'semiconductor'
        ? 'fac_semis'
        : f.kind === 'aerospace'
        ? 'fac_aero'
        : 'fac_mfg_logistics';
    items.push({
      id: f.id,
      layerId: 'facilities',
      subLayerId,
      category:
        f.kind === 'semiconductor'
          ? 'Semiconductor Hub'
          : f.kind === 'aerospace'
          ? 'Aerospace Plant'
          : 'Tech / Logistics',
      name: f.name,
      secondaryLabel: `${f.city}, ${f.country}`,
      lat: f.lat,
      lng: f.lng,
      attributes: [
        { label: 'Location', value: `${f.city}, ${f.country}` },
        { label: 'Specialty', value: f.specialty },
      ],
      source: f.source,
    });
  }

  // Change Detection Benchmarks
  for (const ch of GLOBAL_CHANGE_DETECTION_SITES) {
    const subLayerId =
      ch.kind === 'coastal_reclamation'
        ? 'chg_coastal'
        : ch.kind === 'hydro_environmental'
        ? 'chg_hydro_env'
        : 'chg_urban_mega';
    items.push({
      id: ch.id,
      layerId: 'change_detect',
      subLayerId,
      category: 'Change Benchmark',
      name: ch.name,
      secondaryLabel: `${ch.baselineYear}→${ch.comparisonYear} · ${ch.country}`,
      lat: ch.lat,
      lng: ch.lng,
      attributes: [
        { label: 'Comparison Window', value: `${ch.baselineYear} → ${ch.comparisonYear}` },
        { label: 'Country', value: ch.country },
        { label: 'Observed Change', value: ch.observedChange },
      ],
      source: ch.source,
    });
  }

  cachedAllItems = items;
  return items;
}

export function getItemsForLayer(layerId: string): UnifiedGisSearchItem[] {
  return buildAllGisSearchItems().filter((item) => item.layerId === layerId);
}

export function getItemCountByLayer(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const layer of GIS_LAYER_DEFINITIONS) {
    counts[layer.id] = 0;
  }
  for (const item of buildAllGisSearchItems()) {
    counts[item.layerId] = (counts[item.layerId] || 0) + 1;
  }
  return counts;
}

export function searchAllGisFeatures(query: string, limit = 40): UnifiedGisSearchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const scored: Array<{ item: UnifiedGisSearchItem; score: number }> = [];
  for (const item of buildAllGisSearchItems()) {
    const cleanName = item.name
      .replace(/^[\p{Regional_Indicator}\s]+/gu, '')
      .trim()
      .toLowerCase();
    const rawName = item.name.toLowerCase();
    const sec = item.secondaryLabel.toLowerCase();
    const cat = item.category.toLowerCase();
    const src = item.source.toLowerCase();

    let score = 99;
    if (cleanName === q || rawName === q) {
      score = item.subLayerId === 'admin_country_all_nations' ? 0 : 1;
    } else if (cleanName.startsWith(q) || rawName.startsWith(q)) {
      score = item.subLayerId === 'admin_country_all_nations' ? 2 : 3;
    } else if (cleanName.includes(q) || rawName.includes(q)) {
      score = item.subLayerId === 'admin_country_all_nations' ? 4 : 5;
    } else if (sec.startsWith(q)) {
      score = 6;
    } else if (sec.includes(q)) {
      score = 7;
    } else if (cat.includes(q) || src.includes(q)) {
      score = 8;
    } else {
      continue;
    }
    scored.push({ item, score });
  }
  scored.sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
  return scored.slice(0, limit).map((s) => s.item);
}
