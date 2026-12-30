import test from 'node:test';
import assert from 'node:assert/strict';
import { GEOINT_LAYERS_CATALOG, computeGeodesicDistanceKm, exportMapToGeoJson } from './geointAtlas';

test('GEOINT layers catalog contains required licensed spatial layers with provenance metadata', () => {
  assert.ok(GEOINT_LAYERS_CATALOG.length >= 5);
  const esri = GEOINT_LAYERS_CATALOG.find((l) => l.id === 'layer-esri-imagery');
  assert.ok(esri);
  assert.equal(esri?.provider, 'Esri / Maxar / Earthstar Geographics');
  assert.ok(esri?.resolution.includes('0.3m'));
  assert.ok(esri?.license.length > 0);
  assert.ok(esri?.limitations.length > 0);
});

test('computeGeodesicDistanceKm computes accurate distances between coordinates', () => {
  const pts = [
    { lat: 51.954, lng: 4.022 },
    { lat: 52.367, lng: 4.904 },
  ];
  const dist = computeGeodesicDistanceKm(pts);
  assert.ok(dist > 50 && dist < 100);
});

test('exportMapToGeoJson builds valid GeoJSON feature collection from pins', () => {
  const mockPins = [
    { id: 'pin-1', title: 'Maasvlakte Anchorage', category: 'Port', lat: 51.954, lng: 4.022, notes: '11 vessels holding' },
  ];
  const jsonStr = exportMapToGeoJson(mockPins);
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.type, 'FeatureCollection');
  assert.equal(parsed.features.length, 1);
  assert.equal(parsed.features[0].properties.title, 'Maasvlakte Anchorage');
  assert.equal(parsed.features[0].geometry.coordinates[0], 4.022);
  assert.equal(parsed.features[0].geometry.coordinates[1], 51.954);
});

test('GLOBAL_STRATEGIC_RIVERS catalog contains multi-point paths with authentic basins and sources', async () => {
  const { GLOBAL_STRATEGIC_RIVERS } = await import('../data/gisFeatureCatalog');
  assert.ok(GLOBAL_STRATEGIC_RIVERS.length >= 10);
  for (const river of GLOBAL_STRATEGIC_RIVERS) {
    assert.ok(
      river.id.startsWith('river-') || river.id.startsWith('canal-'),
      `Unexpected river/canal id: ${river.id}`
    );
    assert.ok(river.name.length > 0);
    assert.ok(river.lengthKm > 0);
    assert.ok(river.countries.length >= 1);
    assert.ok(
      river.path.length >= (river.kind === 'canal' ? 2 : 5),
      `${river.name} must have sufficient waypoints for realistic channel rendering`
    );
    assert.ok(river.source.length > 0);
    for (const pt of river.path) {
      assert.ok(pt.lat >= -90 && pt.lat <= 90);
      assert.ok(pt.lng >= -180 && pt.lng <= 180);
    }
  }
});

test('GLOBAL_STRATEGIC_AIRPORTS catalog contains verified international codes, coordinates, and runway counts', async () => {
  const { GLOBAL_STRATEGIC_AIRPORTS } = await import('../data/gisFeatureCatalog');
  assert.ok(GLOBAL_STRATEGIC_AIRPORTS.length >= 30);
  const ams = GLOBAL_STRATEGIC_AIRPORTS.find((a) => a.iata === 'AMS');
  assert.ok(ams);
  assert.equal(ams?.icao, 'EHAM');
  assert.equal(ams?.runwayCount, 6);
  assert.equal(ams?.country, 'Netherlands');

  const jfk = GLOBAL_STRATEGIC_AIRPORTS.find((a) => a.iata === 'JFK');
  assert.ok(jfk);
  assert.equal(jfk?.icao, 'KJFK');

  const sin = GLOBAL_STRATEGIC_AIRPORTS.find((a) => a.iata === 'SIN');
  assert.ok(sin);
  assert.equal(sin?.icao, 'WSSS');

  for (const apt of GLOBAL_STRATEGIC_AIRPORTS) {
    assert.equal(apt.iata.length, 3);
    assert.equal(apt.icao.length, 4);
    assert.ok(apt.lat >= -90 && apt.lat <= 90);
    assert.ok(apt.lng >= -180 && apt.lng <= 180);
    assert.ok(apt.runwayCount >= 1);
    assert.ok(apt.source.length > 0);
  }
});

test('GLOBAL_STRATEGIC_SEAPORTS, ENERGY_SITES, and DAMS catalogs contain authentic facilities with provenance', async () => {
  const {
    GLOBAL_STRATEGIC_SEAPORTS,
    GLOBAL_ENERGY_SITES,
    GLOBAL_STRATEGIC_DAMS,
  } = await import('../data/gisFeatureCatalog');
  assert.ok(GLOBAL_STRATEGIC_SEAPORTS.length >= 10);
  assert.ok(GLOBAL_ENERGY_SITES.length >= 8);
  assert.ok(GLOBAL_STRATEGIC_DAMS.length >= 7);

  const rotterdam = GLOBAL_STRATEGIC_SEAPORTS.find((p) => p.unlocode === 'NLRTM');
  assert.ok(rotterdam);
  assert.ok(rotterdam?.annualTeuMillions > 10);

  const zaporizhzhia = GLOBAL_ENERGY_SITES.find((s) => s.id === 'nuc-zaporizhzhia');
  assert.ok(zaporizhzhia);
  assert.equal(zaporizhzhia?.type, 'Nuclear Generation');

  const threeGorges = GLOBAL_STRATEGIC_DAMS.find((d) => d.id === 'dam-three-gorges');
  assert.ok(threeGorges);
  assert.equal(threeGorges?.installedCapacityMw, 22500);
});

test('All 16 GIS layers have unique IDs, valid sub-layers, and non-empty catalogs', async () => {
  const catalog = await import('../data/gisFeatureCatalog');
  assert.equal(catalog.GIS_LAYER_DEFINITIONS.length, 16);

  const seenLayerIds = new Set<string>();
  const seenSubIds = new Set<string>();
  for (const layer of catalog.GIS_LAYER_DEFINITIONS) {
    assert.ok(!seenLayerIds.has(layer.id), `Duplicate layer id: ${layer.id}`);
    seenLayerIds.add(layer.id);
    assert.ok(layer.subLayers.length >= 1, `${layer.id} must have >= 1 sub-layer`);
    for (const sub of layer.subLayers) {
      assert.equal(sub.parentLayerId, layer.id);
      assert.ok(!seenSubIds.has(sub.id), `Duplicate sub-layer id: ${sub.id}`);
      seenSubIds.add(sub.id);
    }
  }

  const datasets = [
    ['rivers', catalog.GLOBAL_STRATEGIC_RIVERS],
    ['lakes', catalog.GLOBAL_MAJOR_LAKES],
    ['airports', catalog.GLOBAL_STRATEGIC_AIRPORTS],
    ['seaports', catalog.GLOBAL_STRATEGIC_SEAPORTS],
    ['energy', catalog.GLOBAL_ENERGY_SITES],
    ['pipelines', catalog.GLOBAL_STRATEGIC_PIPELINES],
    ['dams', catalog.GLOBAL_STRATEGIC_DAMS],
    ['highways', catalog.GLOBAL_HIGHWAY_CORRIDORS],
    ['terrain', catalog.GLOBAL_TERRAIN_FEATURES],
    ['admin', catalog.GLOBAL_ADMIN_POINTS],
    ['railHubs', catalog.GLOBAL_RAIL_HUBS],
    ['chokepoints', catalog.GLOBAL_MARITIME_CHOKEPOINTS],
    ['criticalInfra', catalog.GLOBAL_CRITICAL_INFRA],
    ['subseaCables', catalog.GLOBAL_SUBMARINE_CABLES],
    ['diplomatic', catalog.GLOBAL_DIPLOMATIC_SITES],
    ['industrial', catalog.GLOBAL_INDUSTRIAL_SITES],
    ['changeDetection', catalog.GLOBAL_CHANGE_DETECTION_SITES],
  ] as const;

  for (const [name, list] of datasets) {
    assert.ok(list.length > 0, `Catalog ${name} must not be empty`);
  }

  for (const item of [
    ...catalog.GLOBAL_MAJOR_LAKES,
    ...catalog.GLOBAL_TERRAIN_FEATURES,
    ...catalog.GLOBAL_ADMIN_POINTS,
    ...catalog.GLOBAL_RAIL_HUBS,
    ...catalog.GLOBAL_MARITIME_CHOKEPOINTS,
    ...catalog.GLOBAL_CRITICAL_INFRA,
    ...catalog.GLOBAL_DIPLOMATIC_SITES,
    ...catalog.GLOBAL_INDUSTRIAL_SITES,
    ...catalog.GLOBAL_CHANGE_DETECTION_SITES,
  ]) {
    assert.ok(Number.isFinite(item.lat) && item.lat >= -90 && item.lat <= 90, `Bad lat on ${item.name}`);
    assert.ok(Number.isFinite(item.lng) && item.lng >= -180 && item.lng <= 180, `Bad lng on ${item.name}`);
  }
});

test('WORLD_COUNTRIES contains all ~250 countries and territories with valid metadata', async () => {
  const { WORLD_COUNTRIES, getWorldCountryByIso3 } = await import('../data/worldCountries');
  assert.ok(WORLD_COUNTRIES.length >= 249, `Expected >= 249 countries, got ${WORLD_COUNTRIES.length}`);

  const seenIso3 = new Set<string>();
  let withCapitalCoords = 0;
  for (const c of WORLD_COUNTRIES) {
    assert.equal(c.iso2.length, 2, `Invalid iso2 for ${c.name}`);
    assert.equal(c.iso3.length, 3, `Invalid iso3 for ${c.name}`);
    assert.ok(!seenIso3.has(c.iso3), `Duplicate iso3 ${c.iso3}`);
    seenIso3.add(c.iso3);
    assert.ok(Number.isFinite(c.lat) && c.lat >= -90 && c.lat <= 90, `Invalid lat for ${c.name}`);
    assert.ok(Number.isFinite(c.lng) && c.lng >= -180 && c.lng <= 180, `Invalid lng for ${c.name}`);
    if (c.capitalLat !== null && c.capitalLng !== null) withCapitalCoords++;
  }
  assert.ok(withCapitalCoords >= 200, `Expected >= 200 capitals with coordinates, got ${withCapitalCoords}`);

  const india = getWorldCountryByIso3('IND');
  assert.ok(india);
  assert.equal(india?.capital, 'New Delhi');
  assert.ok(india?.borders.includes('NPL'));

  const bhutan = getWorldCountryByIso3('BTN');
  assert.ok(bhutan);
  assert.equal(bhutan?.capital, 'Thimphu');
});

test('gisLayerHelpers toggle sub-layers/parents and search countries & features accurately', async () => {
  const {
    getDefaultActiveGisLayers,
    getDefaultActiveSubLayers,
    isSubLayerVisible,
    toggleSubLayerState,
    toggleParentLayerState,
    getItemCountByLayer,
    searchAllGisFeatures,
  } = await import('./gisLayerHelpers');

  const activeLayers = getDefaultActiveGisLayers();
  const activeSubs = getDefaultActiveSubLayers();
  assert.equal(activeLayers.length, 16);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rivers_water', 'water_rivers'), true);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rivers_water', 'water_canals'), true);

  // Turning off one sub-layer leaves parent active and sibling visible
  const t1 = toggleSubLayerState(activeLayers, activeSubs, 'water_canals');
  assert.equal(isSubLayerVisible(t1.activeGisLayers, t1.activeSubLayers, 'rivers_water', 'water_canals'), false);
  assert.equal(isSubLayerVisible(t1.activeGisLayers, t1.activeSubLayers, 'rivers_water', 'water_rivers'), true);
  assert.ok(t1.activeGisLayers.includes('rivers_water'));

  // Turning off parent hides all its sub-layers
  const t2 = toggleParentLayerState(activeLayers, activeSubs, 'admin_country');
  assert.ok(!t2.activeGisLayers.includes('admin_country'));
  assert.equal(isSubLayerVisible(t2.activeGisLayers, t2.activeSubLayers, 'admin_country', 'admin_country_all_nations'), false);

  // Counts cover all 16 layers including 250+ countries
  const counts = getItemCountByLayer();
  assert.ok(counts.admin_country >= 250);
  assert.ok(counts.airports >= 50);
  assert.ok(counts.rivers_water >= 35);
  assert.ok(counts.maritime_ports >= 30);

  // Global search ranks exact country match first ahead of basin substring matches
  const indiaMatches = searchAllGisFeatures('India');
  assert.ok(indiaMatches.length > 0);
  assert.equal(indiaMatches[0].subLayerId, 'admin_country_all_nations');
  assert.ok(indiaMatches[0].name.includes('India'));

  const tsmcMatches = searchAllGisFeatures('TSMC');
  assert.ok(tsmcMatches.some((m) => m.layerId === 'facilities'));

  const hormuzMatches = searchAllGisFeatures('Hormuz');
  assert.ok(hormuzMatches.some((m) => m.layerId === 'shipping_lanes'));

  // OpenRailwayMap detailed track tiles are enabled by default; optional specialty overlays default off
  const { GIS_LAYER_DEFINITIONS } = await import('../data/gisFeatureCatalog');
  const railDef = GIS_LAYER_DEFINITIONS.find((l) => l.id === 'rail_net');
  assert.ok(railDef?.hasTiles);
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_orm_standard'));
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_orm_maxspeed'));
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_orm_electrification'));
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_orm_standard'), true);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_orm_maxspeed'), false);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_orm_electrification'), false);
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_orm_gauge'));
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_orm_signals'));
  assert.ok(railDef?.subLayers.some((s) => s.id === 'rail_stations_all_types'));
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_orm_gauge'), false);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_orm_signals'), false);
  assert.equal(isSubLayerVisible(activeLayers, activeSubs, 'rail_net', 'rail_stations_all_types'), true);
});

test('All 10 rail types, 30+ global stations, XML parser, and OSM rail classifier work accurately', async () => {
  const { RAIL_TYPE_CATEGORIES, WORLD_RAIL_STATIONS } = await import('../data/globalAllRailTypes');
  const { parseIrishRailXml, classifyOsmRailType } = await import('../../server/railLiveFeeds');

  assert.equal(RAIL_TYPE_CATEGORIES.length, 10);
  assert.ok(WORLD_RAIL_STATIONS.length >= 30, `Expected >= 30 rail stations, got ${WORLD_RAIL_STATIONS.length}`);

  const coveredTypes = new Set(WORLD_RAIL_STATIONS.flatMap((s) => s.railTypes));
  for (const cat of RAIL_TYPE_CATEGORIES) {
    assert.ok(coveredTypes.has(cat.id), `No station covers rail type ${cat.id}`);
  }
  for (const st of WORLD_RAIL_STATIONS) {
    assert.ok(Number.isFinite(st.lat) && st.lat >= -90 && st.lat <= 90, `Bad lat on ${st.name}`);
    assert.ok(Number.isFinite(st.lng) && st.lng >= -180 && st.lng <= 180, `Bad lng on ${st.name}`);
    assert.ok(st.referenceServices.length >= 1, `${st.name} must include reference services`);
  }

  const sampleXml = `
    <ArrayOfObjStationData>
      <objStationData>
        <Traincode>E812</Traincode>
        <Origin>Malahide</Origin>
        <Destination>Bray</Destination>
        <Schdepart>14:15</Schdepart>
        <Expdepart>14:17</Expdepart>
        <Late>2</Late>
        <Status>Running</Status>
        <Traintype>DART</Traintype>
      </objStationData>
    </ArrayOfObjStationData>
  `;
  const parsed = parseIrishRailXml(sampleXml);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].trainCode, 'E812');
  assert.equal(parsed[0].destination, 'Bray');
  assert.equal(parsed[0].delayMin, 2);
  assert.equal(parsed[0].direction, 'departure');

  assert.equal(classifyOsmRailType({ railway: 'station', station: 'subway' }), 'Metro / Subway');
  assert.equal(classifyOsmRailType({ railway: 'tram_stop' }), 'Tram / Light Rail');
  assert.equal(classifyOsmRailType({ station: 'monorail' }), 'Monorail');
  assert.equal(classifyOsmRailType({ railway: 'yard' }), 'Freight Yard');
  assert.equal(classifyOsmRailType({ railway: 'station', gauge: '610' }), 'Narrow-Gauge');
  assert.equal(classifyOsmRailType({ railway: 'station' }), 'Heavy Rail Station');
});

test('All 10 airline types, global hubs, ADS-B phase classifier, and OSM aeroway classifier work accurately', async () => {
  const { AIRLINE_TYPE_CATEGORIES, WORLD_AIRLINE_HUBS } = await import('../data/globalAllAirlineTypes');
  const { classifyAdsbFlightPhase, classifyOsmAerowayType } = await import('../../server/aviationLiveFeeds');

  assert.equal(AIRLINE_TYPE_CATEGORIES.length, 10);
  assert.ok(WORLD_AIRLINE_HUBS.length >= 22, `Expected >= 22 airline hubs, got ${WORLD_AIRLINE_HUBS.length}`);

  const coveredTypes = new Set(WORLD_AIRLINE_HUBS.flatMap((h) => h.airlineTypes));
  for (const cat of AIRLINE_TYPE_CATEGORIES) {
    assert.ok(coveredTypes.has(cat.id), `No hub covers airline type ${cat.id}`);
  }
  for (const hub of WORLD_AIRLINE_HUBS) {
    assert.equal(hub.icao.length, 4, `Invalid ICAO for ${hub.name}`);
    assert.ok(Number.isFinite(hub.lat) && hub.lat >= -90 && hub.lat <= 90, `Bad lat on ${hub.name}`);
    assert.ok(Number.isFinite(hub.lng) && hub.lng >= -180 && hub.lng <= 180, `Bad lng on ${hub.name}`);
    assert.ok(hub.referenceFlights.length >= 1, `${hub.name} must include reference flights`);
  }

  assert.equal(classifyAdsbFlightPhase('ground', 0), 'on_ground');
  assert.equal(classifyAdsbFlightPhase(3500, 1800), 'departure');
  assert.equal(classifyAdsbFlightPhase(4200, -1100), 'arrival');
  assert.equal(classifyAdsbFlightPhase(36000, 0), 'overflight');

  assert.equal(classifyOsmAerowayType({ aeroway: 'heliport' }), 'Heliport / Helipad');
  assert.equal(classifyOsmAerowayType({ aeroway: 'aerodrome', 'aerodrome:type': 'military' }), 'Military Airbase');
  assert.equal(classifyOsmAerowayType({ aeroway: 'aerodrome', seaplane: 'yes' }), 'Seaplane Base');
  assert.equal(classifyOsmAerowayType({ aeroway: 'aerodrome', 'aerodrome:type': 'international' }), 'International Airport');
  assert.equal(classifyOsmAerowayType({ aeroway: 'airstrip' }), 'Airstrip / Glider');
});
