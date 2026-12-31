import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectVesselLoiteringAnomalies,
  evaluateConstructionAnomalies,
  interpolateAssetAtTime,
  resolveSpatialOntologyEdges,
  screenPointToLatLng,
  suggestOntologyRelationship,
} from './geotemporalOntology';
import type { RealTimeAsset } from '../components/MapWorkspace';
import { GLOBAL_CHANGE_DETECTION_SITES } from '../data/gisFeatureCatalog';
import type { EntityLink, IntelEntity, MapPin } from '../types/intel';

test('screenPointToLatLng maps viewport center back to camera center coordinates', () => {
  const res = screenPointToLatLng(400, 300, 800, 600, { lat: 51.95, lng: 4.0 }, 8);
  assert.ok(Math.abs(res.lat - 51.95) < 0.001);
  assert.ok(Math.abs(res.lng - 4.0) < 0.001);

  const southEast = screenPointToLatLng(600, 450, 800, 600, { lat: 51.95, lng: 4.0 }, 8);
  assert.ok(southEast.lat < 51.95, 'Lower Y screen point maps south');
  assert.ok(southEast.lng > 4.0, 'Rightward X screen point maps east');
});

test('resolveSpatialOntologyEdges resolves coordinates from entity or matching case pin', () => {
  const entities: IntelEntity[] = [
    {
      id: 'e1',
      caseId: 'c1',
      name: 'Harbor Broker',
      type: 'Person',
      notes: '',
      x: 100,
      y: 100,
      lat: 51.91,
      lng: 4.48,
      entitySubtype: 'person',
    },
    {
      id: 'e2',
      caseId: 'c1',
      name: 'Maasvlakte II',
      type: 'Infrastructure',
      notes: '',
      x: 220,
      y: 180,
    },
  ];
  const pins: MapPin[] = [
    {
      id: 'p1',
      caseId: 'c1',
      title: 'Maasvlakte II Automated Terminal',
      category: 'Facility',
      lat: 51.96,
      lng: 4.01,
      notes: '',
      capturedAt: '2026-01-01',
      confidence: 'Verified',
      addedById: 'a1',
    },
  ];
  const links: EntityLink[] = [
    {
      id: 'l1',
      caseId: 'c1',
      fromId: 'e1',
      toId: 'e2',
      relationship: 'OBSERVED_AT',
      confidence: 'Confirmed',
    },
  ];

  const edges = resolveSpatialOntologyEdges(entities, links, pins);
  assert.equal(edges.length, 1);
  assert.equal(edges[0].fromLat, 51.91);
  assert.equal(edges[0].toLat, 51.96);
  assert.equal(edges[0].relationship, 'OBSERVED_AT');
});

test('suggestOntologyRelationship returns domain-accurate predicates across groups', () => {
  assert.equal(suggestOntologyRelationship('person', 'vehicle'), 'OPERATES');
  assert.equal(suggestOntologyRelationship('vehicle', 'facility'), 'DOCKED_AT');
  assert.equal(suggestOntologyRelationship('facility', 'event'), 'CONSTRUCTED_AT');
});

function makeTestVesselFixtures(nowMs: number): RealTimeAsset[] {
  const hr = 3_600_000;
  const iso = (offsetHrs: number) => new Date(nowMs + offsetHrs * hr).toISOString();
  const build = (
    id: string,
    callsign: string,
    pts: Array<{ lat: number; lng: number; h: number }>
  ): RealTimeAsset => ({
    id,
    callsign,
    type: 'Vessel',
    lat: pts[pts.length - 1].lat,
    lng: pts[pts.length - 1].lng,
    heading: 90,
    speedKnots: 2.0,
    mission: 'Unit Test Vessel Trajectory',
    status: 'Transit',
    lastPingIso: iso(pts[pts.length - 1].h),
    verifiedLive: true,
    waypoints: pts.map((p) => ({ lat: p.lat, lng: p.lng, timestamp: iso(p.h) })),
    trail: pts.map((p) => ({ lat: p.lat, lng: p.lng })),
  });

  return [
    build('test-vessel-1', 'TEST-VESSEL-A', [
      { lat: 36.22, lng: 22.38, h: -68 },
      { lat: 36.38, lng: 22.64, h: -58 },
      { lat: 36.44, lng: 22.71, h: -46 },
      { lat: 36.41, lng: 22.76, h: -36 },
      { lat: 36.45, lng: 22.73, h: -24 },
      { lat: 36.42, lng: 22.69, h: -14 },
      { lat: 36.44, lng: 22.72, h: -4 },
      { lat: 36.36, lng: 22.84, h: 0 },
    ]),
    build('test-vessel-2', 'TEST-VESSEL-B', [
      { lat: 1.54, lng: 104.22, h: -64 },
      { lat: 1.48, lng: 104.48, h: -52 },
      { lat: 1.51, lng: 104.53, h: -40 },
      { lat: 1.47, lng: 104.51, h: -28 },
      { lat: 1.50, lng: 104.55, h: -16 },
      { lat: 1.46, lng: 104.52, h: -6 },
      { lat: 1.38, lng: 104.35, h: 0 },
    ]),
  ];
}

test('interpolateAssetAtTime scrubs vessel trajectory cleanly across 72h window', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const fixtures = makeTestVesselFixtures(now);
  const v1 = fixtures[0];
  const winStart = now - 72 * 3_600_000;

  const early = interpolateAssetAtTime(v1, now - 68 * 3_600_000, winStart, now);
  const mid = interpolateAssetAtTime(v1, now - 30 * 3_600_000, winStart, now);
  const end = interpolateAssetAtTime(v1, now, winStart, now);

  assert.equal(early.trail.length, 1);
  assert.ok(mid.trail.length >= 3 && mid.trail.length < v1.trail.length);
  assert.equal(end.trail.length, v1.trail.length);
});

test('detectVesselLoiteringAnomalies identifies loitering patterns and excludes fast steady transits', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const winStart = now - 72 * 3_600_000;
  const fixtures = makeTestVesselFixtures(now);

  const straightTransit: RealTimeAsset = {
    ...fixtures[0],
    id: 'straight-liner',
    callsign: 'EXPRESS-LINER-TEST',
    waypoints: [
      { lat: 35.0, lng: 18.0, timestamp: new Date(now - 20 * 3_600_000).toISOString() },
      { lat: 35.5, lng: 20.0, timestamp: new Date(now - 14 * 3_600_000).toISOString() },
      { lat: 36.0, lng: 22.0, timestamp: new Date(now - 8 * 3_600_000).toISOString() },
      { lat: 36.5, lng: 24.0, timestamp: new Date(now - 2 * 3_600_000).toISOString() },
    ],
    trail: [
      { lat: 35.0, lng: 18.0 },
      { lat: 35.5, lng: 20.0 },
      { lat: 36.0, lng: 22.0 },
      { lat: 36.5, lng: 24.0 },
    ],
  };

  const detected = detectVesselLoiteringAnomalies([...fixtures, straightTransit], winStart, now);
  assert.equal(detected.length, 2);
  assert.ok(detected.every((d) => d.kind === 'vessel_loitering'));
  assert.ok(!detected.some((d) => d.title.includes('EXPRESS-LINER-TEST')));
});

test('evaluateConstructionAnomalies evaluates all 14 global change benchmarks across cursor progression', () => {
  const midCursor = Date.UTC(2022, 6, 1);
  const results = evaluateConstructionAnomalies(GLOBAL_CHANGE_DETECTION_SITES, [], midCursor);
  assert.equal(results.length, 14);
  const tus = results.find((r) => r.title.includes('Tuas Mega-Port'));
  assert.ok(tus);
  assert.ok((tus.progressPct ?? 0) > 40 && (tus.progressPct ?? 0) < 95);
});
