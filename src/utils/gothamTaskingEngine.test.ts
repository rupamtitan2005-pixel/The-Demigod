import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TASKING_RULES,
  buildAvailableSensorPlatforms,
  buildCirclePolygonCoords,
  buildConcentricRangeRings,
  buildCoverageWebSpecs,
  computePassPointAtProgress,
  computeSensorPassWindows,
  computeTaskingArcLinks,
  computeTopocentricLookAngle,
  createManualTaskOrder,
  evaluateTaskingRules,
  formatEtaLabel,
  getAllowedTaskTransitions,
  selectBestPlatformForTarget,
  transitionTaskStatus,
  type SensorPlatform,
} from './gothamTaskingEngine';
import type { GeotemporalAnomaly } from './geotemporalOntology';

const TEST_LIVE_PLATFORMS: SensorPlatform[] = [
  {
    id: 'live-sat-1',
    name: 'ISS (ZARYA)',
    domain: 'space',
    modalities: ['EO', 'SAR'],
    lat: 26.5,
    lng: 56.2,
    altitudeKm: 420,
    cruiseSpeedKmh: 27600,
    footprintRadiusKm: 170,
    liveTrack: true,
    source: 'CelesTrak Live TLE',
    availability: 'Ready',
  },
  {
    id: 'live-air-1',
    name: 'TEST-AIR-1',
    domain: 'air',
    modalities: ['FLIR', 'EO', 'SIGINT'],
    lat: 35.8,
    lng: 32.1,
    altitudeKm: 10.5,
    cruiseSpeedKmh: 820,
    footprintRadiusKm: 95,
    liveTrack: true,
    source: 'Live ADS-B Feed',
    availability: 'Ready',
  },
];

test('empty live fleet returns honest empty results and never injects fabricated platforms', () => {
  assert.deepEqual(buildAvailableSensorPlatforms([]), []);
  assert.equal(selectBestPlatformForTarget([], 26.2, 56.4, 'space', 'SAR'), null);

  const proposals = evaluateTaskingRules({
    rules: DEFAULT_TASKING_RULES,
    platforms: [],
    earthquakes: [
      { id: 'eq-1', title: 'M5.5 Ridge', mag: 5.5, lat: 35.1, lng: 141.2, depthKm: 32, timeUtc: '2026-12-31T00:00:00Z' },
    ],
  });
  assert.deepEqual(proposals, []);
});

test('evaluateTaskingRules proposes HITL orders for loitering, change, and seismic thresholds using live platforms', () => {
  const anomalies: GeotemporalAnomaly[] = [
    {
      id: 'anom-loiter-1',
      kind: 'vessel_loitering',
      title: 'Test Tanker',
      subject: 'Test Tanker',
      lat: 26.2,
      lng: 56.4,
      severity: 'High',
      summary: 'Loitered 24h in anchorage.',
      startMs: 0,
      peakMs: 1000,
      endMs: 2000,
      dwellHours: 24,
      dispersionKm: 8.5,
      avgSpeedKnots: 0.4,
      source: 'Live AIS Test Fixture',
    },
    {
      id: 'anom-change-1',
      kind: 'construction_change',
      title: 'Port Berth Expansion',
      subject: 'Port Berth Expansion',
      lat: 22.1,
      lng: 69.8,
      severity: 'High',
      summary: 'New quay wall detected.',
      startMs: 0,
      peakMs: 1000,
      endMs: 2000,
      progressPct: 76,
      source: 'EO Test Fixture',
    },
    {
      id: 'anom-change-low',
      kind: 'construction_change',
      title: 'Minor Yard Clearing',
      subject: 'Minor Yard Clearing',
      lat: 10.0,
      lng: 20.0,
      severity: 'Moderate',
      summary: 'Below rule threshold.',
      startMs: 0,
      peakMs: 1000,
      endMs: 2000,
      progressPct: 25,
      source: 'EO Test Fixture',
    },
  ];

  const orders = evaluateTaskingRules({
    rules: DEFAULT_TASKING_RULES,
    platforms: TEST_LIVE_PLATFORMS,
    anomalies,
    earthquakes: [
      { id: 'eq-1', title: 'M5.4 Offshore Ridge', mag: 5.4, lat: 35.1, lng: 141.2, depthKm: 32, timeUtc: '2026-12-31T00:00:00Z' },
      { id: 'eq-2', title: 'M3.2 Minor Tremor', mag: 3.2, lat: 35.2, lng: 141.3, depthKm: 12, timeUtc: '2026-12-31T00:00:00Z' },
    ],
  });

  assert.equal(orders.length, 3);
  assert.ok(orders.every((o) => o.status === 'pending_review'));
  assert.ok(orders.every((o) => o.platformId.startsWith('live-')));

  // Deduplication check
  const secondPass = evaluateTaskingRules({
    rules: DEFAULT_TASKING_RULES,
    platforms: TEST_LIVE_PLATFORMS,
    anomalies,
    existingOrders: orders,
  });
  assert.equal(secondPass.length, 0);
});

test('HITL lifecycle transitions enforce valid paths and record audit entries & overrides', () => {
  const manual = createManualTaskOrder({
    title: 'Inspect Anchorage',
    targetName: 'Target Alpha',
    targetLat: 25.12,
    targetLng: 56.45,
    modality: 'SAR',
    priority: 'High',
    platform: TEST_LIVE_PLATFORMS[0],
  });

  assert.equal(manual.status, 'approved');
  assert.deepEqual(getAllowedTaskTransitions('approved'), ['dispatched', 'rejected', 'overridden']);

  const dispatched = transitionTaskStatus(manual, 'dispatched', 'Duty Officer', 'Task queued');
  assert.equal(dispatched.status, 'dispatched');
  assert.equal(dispatched.audit.length, 2);

  // Invalid jump: dispatched -> pending_review is ignored
  const invalid = transitionTaskStatus(dispatched, 'pending_review', 'Duty Officer');
  assert.equal(invalid.status, 'dispatched');

  // Override reassigns platform and recalculates ETA/distance
  const airPlatform = TEST_LIVE_PLATFORMS[1];
  const overridden = transitionTaskStatus(dispatched, 'overridden', 'Commander', 'Tasking air asset', airPlatform);
  assert.equal(overridden.status, 'overridden');
  assert.equal(overridden.platformId, airPlatform.id);
  assert.equal(overridden.domain, 'air');
});

test('buildAvailableSensorPlatforms returns ONLY real live tracks', () => {
  const fleet = buildAvailableSensorPlatforms([
    { id: 's1', callsign: 'NOAA-20', type: 'Satellite', lat: 40, lng: 10 },
    { id: 'a1', callsign: 'RECON-4', type: 'Airborne', lat: 36, lng: 25, military: true },
    { id: 'v1', callsign: 'VESSEL-1', type: 'Vessel', lat: 24, lng: 58 },
  ]);
  assert.equal(fleet.length, 3);
  assert.ok(fleet.every((p) => p.liveTrack && p.id.startsWith('live-')));
});

test('computeTaskingArcLinks filters out completed, rejected, and missing-platform orders', () => {
  const base = createManualTaskOrder({
    title: 'Active Arc',
    targetName: 'Target A',
    targetLat: 26,
    targetLng: 56,
    modality: 'EO',
    priority: 'Critical',
    platform: TEST_LIVE_PLATFORMS[0],
  });
  const orphan = { ...base, id: 'orphan-1', platformId: 'nonexistent-plat' };
  const rejected = transitionTaskStatus(
    { ...base, id: 'r1', status: 'pending_review' },
    'rejected',
    'Analyst'
  );
  const completed = transitionTaskStatus(
    { ...base, id: 'c1', status: 'collecting' },
    'completed',
    'Analyst'
  );

  const arcs = computeTaskingArcLinks([base, orphan, rejected, completed], TEST_LIVE_PLATFORMS);
  assert.equal(arcs.length, 1);
  assert.equal(arcs[0].orderId, base.id);
  assert.equal(arcs[0].color, '#EF4444');
});

test('computeTopocentricLookAngle computes real spherical geometry', () => {
  const overhead = computeTopocentricLookAngle(25, 55, 25, 55, 420);
  assert.equal(overhead.elDeg, 90);
  assert.equal(overhead.aboveHorizon, true);
  assert.ok(Math.abs(overhead.slantRangeKm - 420) < 0.2);

  const oppositeSide = computeTopocentricLookAngle(0, 0, 0, 180, 420);
  assert.equal(oppositeSide.elDeg, 0);
  assert.equal(oppositeSide.aboveHorizon, false);
  assert.ok(oppositeSide.rawElDeg < 0);

  const north = computeTopocentricLookAngle(20, 10, 22, 10, 400);
  assert.ok(north.azDeg < 1 || north.azDeg > 359);
  assert.ok(north.elDeg > 50 && north.elDeg < 75);
});

test('computeSensorPassWindows returns null without live platform and real ephemeris arc when orbitTrack exists', () => {
  const order = createManualTaskOrder({
    title: 'ISS EO Pass',
    targetName: 'Target Alpha',
    targetLat: 26.5,
    targetLng: 56.2,
    modality: 'EO',
    priority: 'High',
    platform: TEST_LIVE_PLATFORMS[0],
  });

  assert.equal(computeSensorPassWindows(order, null), null);

  const instant = computeSensorPassWindows(order, TEST_LIVE_PLATFORMS[0], 1_767_200_000_000);
  assert.ok(instant);
  assert.equal(instant.hasEphemeris, false);
  assert.equal(instant.skyplotArc.length, 1);
  assert.equal(computePassPointAtProgress(instant, 0.5).phase, 'LIVE');

  const withTrack: SensorPlatform = {
    ...TEST_LIVE_PLATFORMS[0],
    orbitTrack: [
      { lat: 20, lng: 56.2 },
      { lat: 23, lng: 56.2 },
      { lat: 26.5, lng: 56.2 },
      { lat: 30, lng: 56.2 },
      { lat: 33, lng: 56.2 },
    ],
  };
  const pass = computeSensorPassWindows(order, withTrack, 1_767_200_000_000);
  assert.ok(pass);
  assert.equal(pass.hasEphemeris, true);
  assert.equal(pass.skyplotArc.length, 5);
  assert.equal(pass.maxElevationDeg, 90);
  const tca = computePassPointAtProgress(pass, 0.5);
  assert.equal(tca.phase, 'TCA');
  assert.equal(tca.elDeg, 90);
});

test('buildCoverageWebSpecs never injects fake regional hubs', () => {
  assert.deepEqual(buildCoverageWebSpecs([], null), []);

  const aoiOnly = buildCoverageWebSpecs([], { lat: 29.5, lng: 34.2 });
  assert.equal(aoiOnly.length, 1);
  assert.equal(aoiOnly[0].id, 'web-aoi');
  assert.equal(aoiOnly[0].isLiveOrder, false);

  const rings = buildConcentricRangeRings([25, 50, 100, 250]);
  assert.equal(rings.length, 4);
  const coords = buildCirclePolygonCoords(25.2, 55.3, 100, 32);
  assert.equal(coords.length, 33);
  assert.ok(Math.abs(coords[0].lat - coords[32].lat) < 0.0001);
  assert.equal(formatEtaLabel(14), '14m');
  assert.equal(formatEtaLabel(95), '1h 35m');
});

test('/api/live/tracks never emits fabricated reference vessels, submarines, or simulated corridor trains', async () => {
  const { handleApiRequest } = await import('../../server/apiRoutes');
  const res = await handleApiRequest({
    method: 'GET',
    pathname: '/api/live/tracks',
    query: { lat: '20', lng: '18', dist: '25' },
    body: {},
  });
  assert.equal(res.status, 200);
  const data = res.data as {
    counts: { referenceCorridors: number; trains?: number };
    tracks: Array<{ id: string; type: string; verifiedLive: boolean }>;
  };
  assert.equal(data.counts.referenceCorridors, 0);
  assert.equal(data.tracks.some((t) => t.id.startsWith('ref-') || t.id.startsWith('sub-') || t.id.startsWith('trn-rail-')), false);
  assert.equal(data.tracks.some((t) => t.verifiedLive === false), false);
});
