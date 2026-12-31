import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GLOBE_RADIUS,
  computeHorizonLimbPose,
  computeObliqueDiveCameraPose,
  computeSensorFrustumBeam,
  latLngToVec3,
  sampleGreatCircleArcPoint,
} from './gothamGlobeMath';
import {
  buildOsmBuildingsGeometryBuffers,
  parseOsmOverpassBuildings,
} from './osmBuildings';

test('computeObliqueDiveCameraPose produces finite oblique camera position above target', () => {
  const pose = computeObliqueDiveCameraPose(51.954, 4.023, GLOBE_RADIUS + 0.28, 0.075, 0.042, 205);
  const lookLen = Math.hypot(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
  const posLen = Math.hypot(pose.position.x, pose.position.y, pose.position.z);
  assert.ok(Math.abs(lookLen - (GLOBE_RADIUS + 0.28)) < 1e-4);
  assert.ok(posLen > lookLen);
  const dist = Math.hypot(
    pose.position.x - pose.lookAt.x,
    pose.position.y - pose.lookAt.y,
    pose.position.z - pose.lookAt.z
  );
  assert.ok(dist > 0.05 && dist < 0.2);
});

test('computeHorizonLimbPose elevates camera above target looking past horizon limb', () => {
  const pose = computeHorizonLimbPose(51.954, 4.023, GLOBE_RADIUS, 88, 34, 195);
  const posLen = Math.hypot(pose.position.x, pose.position.y, pose.position.z);
  assert.ok(posLen > GLOBE_RADIUS + 50);
  assert.ok(Number.isFinite(pose.lookAt.x) && Number.isFinite(pose.lookAt.y) && Number.isFinite(pose.lookAt.z));
});

test('sampleGreatCircleArcPoint matches start, midpoint lift, and end coordinates', () => {
  const start = sampleGreatCircleArcPoint(51.95, 4.02, 1.26, 103.82, 0, GLOBE_RADIUS, 10);
  const mid = sampleGreatCircleArcPoint(51.95, 4.02, 1.26, 103.82, 0.5, GLOBE_RADIUS, 10);
  const end = sampleGreatCircleArcPoint(51.95, 4.02, 1.26, 103.82, 1, GLOBE_RADIUS, 10);
  const expStart = latLngToVec3(51.95, 4.02, GLOBE_RADIUS);
  const expEnd = latLngToVec3(1.26, 103.82, GLOBE_RADIUS);
  assert.ok(Math.hypot(start.x - expStart.x, start.y - expStart.y, start.z - expStart.z) < 1e-3);
  assert.ok(Math.hypot(end.x - expEnd.x, end.y - expEnd.y, end.z - expEnd.z) < 1e-3);
  assert.ok(Math.abs(Math.hypot(mid.x, mid.y, mid.z) - (GLOBE_RADIUS + 10)) < 1e-3);
});

test('computeSensorFrustumBeam returns exact unit vector and distance', () => {
  const beam = computeSensorFrustumBeam(52, 4, GLOBE_RADIUS + 14, 51.95, 4.02, GLOBE_RADIUS + 0.28);
  assert.ok(beam.length > 10);
  assert.ok(Math.abs(Math.hypot(beam.dir.x, beam.dir.y, beam.dir.z) - 1) < 1e-5);
});

test('parseOsmOverpassBuildings extracts valid footprints cleanly and omits invalid payloads', () => {
  assert.deepEqual(parseOsmOverpassBuildings(null), []);
  assert.deepEqual(parseOsmOverpassBuildings({ elements: [{ type: 'node', id: 1 }] }), []);

  const parsed = parseOsmOverpassBuildings({
    elements: [
      {
        type: 'way',
        id: 101,
        tags: { name: 'Terminal Shed', 'building:levels': '4' },
        geometry: [
          { lat: 51.95, lon: 4.02 },
          { lat: 51.9502, lon: 4.02 },
          { lat: 51.9502, lon: 4.0204 },
          { lat: 51.95, lon: 4.0204 },
          { lat: 51.95, lon: 4.02 },
        ],
      },
    ],
  });

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].name, 'Terminal Shed');
  assert.equal(parsed[0].ring.length, 4);
  assert.equal(parsed[0].heightM, 12.8);

  const buffers = buildOsmBuildingsGeometryBuffers(parsed);
  assert.equal(buffers.triangleCount, 12); // 4 walls * 2 tris + 4 roof fan tris
  assert.equal(buffers.positions.length, 12 * 9);
  assert.equal(buffers.normals.length, 12 * 9);
});
