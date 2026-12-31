import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGeotemporalMaritimeBenchmarks,
  detectVesselLoiteringAnomalies,
  evaluateConstructionAnomalies,
  interpolateAssetAtTime,
  resolveSpatialOntologyEdges,
  screenPointToLatLng,
  suggestOntologyRelationship,
} from './geotemporalOntology';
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

test('interpolateAssetAtTime scrubs vessel trajectory cleanly across 72h window', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const benchmarks = buildGeotemporalMaritimeBenchmarks(now);
  const kronos = benchmarks[0];
  const winStart = now - 72 * 3_600_000;

  const early = interpolateAssetAtTime(kronos, now - 68 * 3_600_000, winStart, now);
  const mid = interpolateAssetAtTime(kronos, now - 30 * 3_600_000, winStart, now);
  const end = interpolateAssetAtTime(kronos, now, winStart, now);

  assert.equal(early.trail.length, 1);
  assert.ok(mid.trail.length >= 3 && mid.trail.length < kronos.trail.length);
  assert.equal(end.trail.length, kronos.trail.length);
});

test('detectVesselLoiteringAnomalies identifies benchmark loitering patterns and excludes fast steady transits', () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0);
  const winStart = now - 72 * 3_600_000;
  const benchmarks = buildGeotemporalMaritimeBenchmarks(now);

  const straightTransit = {
    ...benchmarks[0],
    id: 'straight-liner',
    callsign: 'MV EXPRESS LINER',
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

  const detected = detectVesselLoiteringAnomalies([...benchmarks, straightTransit], winStart, now);
  assert.equal(detected.length, 3);
  assert.ok(detected.every((d) => d.kind === 'vessel_loitering'));
  assert.ok(!detected.some((d) => d.title.includes('EXPRESS LINER')));
});

test('evaluateConstructionAnomalies evaluates all 14 global change benchmarks across cursor progression', () => {
  const midCursor = Date.UTC(2022, 6, 1);
  const results = evaluateConstructionAnomalies(GLOBAL_CHANGE_DETECTION_SITES, [], midCursor);
  assert.equal(results.length, 14);
  const tus = results.find((r) => r.title.includes('Tuas Mega-Port'));
  assert.ok(tus);
  assert.ok((tus.progressPct ?? 0) > 40 && (tus.progressPct ?? 0) < 95);
});
