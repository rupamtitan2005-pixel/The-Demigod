import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apertureCircle,
  apertureRadius,
  barrelGain,
  insideAperture,
  KEYHOLE_OUTER_RADIUS,
  lensCoefficients,
  readSensorOptics,
  sceneToScreen,
  screenToScene,
  SENSOR_LENSES,
  unwarpScreenPixel,
  warpScenePixel,
} from './sensorWarp';
import { CITY_POIS, GOD_EYE_CITY_KEYS } from './cityPois';
import {
  computeScopeTerminusAlpha,
  SCOPE_OUTSIDE_ALPHA,
  SCOPE_TERMINUS_ALPHA_NEAR,
  SCOPE_TERMINUS_FAR_M,
  SCOPE_TERMINUS_NEAR_M,
  stepOrbitHeading,
} from './scopeMask';
import { createDefaultSensorParams, GOD_EYE_SENSOR_PRESETS } from './shaders';
import {
  advanceTrackPosition,
  computePilotCameraPose,
  formatLatLonHud,
  getSubSolarPosition,
  latLonToVec3,
} from './liveFeeds';
import { parseLocalGodEyeCommand } from './aiActions';
import { interpolateCablePath, SUBMARINE_CABLES } from './cables';
import {
  computeGsdLabel,
  computeIdealGlobeDistance,
  computeOnaLabel,
  computeSectorRadiusKm,
  countEntitiesInSector,
  decodeGodEyeShareHash,
  DEFAULT_SCENE_SHOTS,
  easeInOutCubic,
  encodeGodEyeShareHash,
  haversineKm,
  latLonToMgrs,
  parseDirectCoordinateQuery,
  subdivideGreatCircle,
} from './geoTelemetry';

test('sensorWarp forward and inverse barrel distortion round-trip accurately', () => {
  const k1 = SENSOR_LENSES.surveillance.k1;
  const k2 = SENSOR_LENSES.surveillance.k2;
  const scenePt = screenToScene(0.45, -0.32, k1, k2);
  const backPt = sceneToScreen(scenePt.x, scenePt.y, k1, k2);
  assert.ok(Math.abs(backPt.x - 0.45) < 1e-6);
  assert.ok(Math.abs(backPt.y - -0.32) < 1e-6);

  const px = { x: 420, y: 260 };
  const warped = warpScenePixel({ ...px }, 1280, 720, 0.4, 0);
  const unwarped = unwarpScreenPixel({ ...warped }, 1280, 720, 0.4, 0);
  assert.ok(Math.abs(unwarped.x - px.x) < 1e-4);
  assert.ok(Math.abs(unwarped.y - px.y) < 1e-4);
});

test('sensorWarp barrelGain, aperture checks, and readSensorOptics behave properly', () => {
  assert.equal(barrelGain(0, 0.25, 0.075), 1);
  assert.ok(barrelGain(0.5, 0.25, 0.075) > 1);

  assert.equal(apertureRadius(640, 360, 1280, 720), 0);
  assert.equal(insideAperture(640, 360, 1280, 720), true);
  assert.equal(insideAperture(0, 0, 1280, 720, KEYHOLE_OUTER_RADIUS), false);

  const circle = apertureCircle(1280, 720);
  assert.equal(circle.x, 640);
  assert.equal(circle.y, 360);
  assert.ok(circle.r > 300);

  const crtCoeff = lensCoefficients('retro', { intensity: 1, distortion: 0.5 });
  assert.ok(Math.abs(crtCoeff.k1 - 0.2) < 1e-6);

  const optics = readSensorOptics({
    surveillance: { enabled: true, uniforms: { intensity: 1 } },
  });
  assert.equal(optics.style, 'surveillance');
  assert.equal(optics.warp, true);
  assert.equal(optics.tube, true);
});

test('CITY_POIS extracted from gods-eye-view satisfy all structural invariants', () => {
  assert.equal(GOD_EYE_CITY_KEYS.length, 9);
  let totalPois = 0;
  for (const key of GOD_EYE_CITY_KEYS) {
    const city = CITY_POIS[key];
    assert.ok(city.name.length > 0);
    assert.ok(city.pois.length >= 1);
    for (const poi of city.pois) {
      totalPois += 1;
      assert.ok(Number.isFinite(poi.lat) && poi.lat >= -90 && poi.lat <= 90);
      assert.ok(Number.isFinite(poi.lon) && poi.lon >= -180 && poi.lon <= 180);
      assert.ok(Number.isFinite(poi.alt) && poi.alt > 0);
      assert.ok(Number.isFinite(poi.pitch) && poi.pitch >= -90 && poi.pitch <= 0);
      assert.ok(Number.isFinite(poi.heading) && poi.heading >= 0 && poi.heading <= 360);
      assert.ok(
        poi.lat >= city.viewBounds.southwest.lat - 0.05 &&
          poi.lat <= city.viewBounds.northeast.lat + 0.05,
        `${key} · ${poi.name} latitude out of viewBounds`
      );
      assert.ok(
        poi.lon >= city.viewBounds.southwest.lng - 0.05 &&
          poi.lon <= city.viewBounds.northeast.lng + 0.05,
        `${key} · ${poi.name} longitude out of viewBounds`
      );
    }
  }
  assert.equal(totalPois, 45);
});

test('scopeMask terminus alpha, orbit stepping, shaders, and liveFeed helpers', () => {
  assert.equal(computeScopeTerminusAlpha(SCOPE_TERMINUS_FAR_M + 1000), SCOPE_OUTSIDE_ALPHA);
  assert.equal(computeScopeTerminusAlpha(SCOPE_TERMINUS_NEAR_M - 1000), SCOPE_TERMINUS_ALPHA_NEAR);
  const clampedRad = stepOrbitHeading(0, 1, 6);
  assert.ok(Math.abs(clampedRad - (1.5 * Math.PI) / 180) < 1e-6);
  const nextRad = stepOrbitHeading(0, 0.1, 6);
  assert.ok(Math.abs(nextRad - (0.6 * Math.PI) / 180) < 1e-6);

  assert.equal(GOD_EYE_SENSOR_PRESETS.length, 6);
  const defaults = createDefaultSensorParams();
  assert.ok(defaults.sensitivity > 0 && defaults.gain > 0);

  const [x, y, z] = latLonToVec3(0, 0, 1);
  assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6);
  assert.equal(formatLatLonHud(28.6139, 77.209), '28.6139°N  77.2090°E');
  const sun = getSubSolarPosition(new Date('2027-01-01T12:00:00Z'));
  assert.ok(sun.lat >= -24 && sun.lat <= 24);
  assert.ok(sun.lon >= -180 && sun.lon <= 180);
});

test('advanceTrackPosition and computePilotCameraPose produce valid kinematics', () => {
  const flightNext = advanceTrackPosition(0, 0, 90, 500, 0.1, 'flight');
  assert.ok(flightNext.lng > 0, 'Eastward flight should increase longitude');
  const vesselNext = advanceTrackPosition(0, 0, 90, 15, 0.1, 'vessel');
  const satNext = advanceTrackPosition(0, 0, 90, 14500, 0.1, 'satellite');
  assert.ok(satNext.lng > flightNext.lng && flightNext.lng > vesselNext.lng);

  // dt clamped to 0.25s max
  const dtLarge = advanceTrackPosition(10, 10, 0, 500, 10, 'flight');
  const dtMax = advanceTrackPosition(10, 10, 0, 500, 0.25, 'flight');
  assert.ok(Math.abs(dtLarge.lat - dtMax.lat) < 1e-9);

  for (const mode of ['pilot', 'chase', 'overhead'] as const) {
    const pose = computePilotCameraPose(35.68, 139.76, 45, 0.025, mode, 1.0);
    const camR = Math.hypot(...pose.cameraPos);
    assert.ok(camR > 1.01, `${mode} camera must stay above unit globe`);
    assert.ok(pose.lookAt.every((v) => Number.isFinite(v)));
    assert.ok(pose.up.every((v) => Number.isFinite(v)));
  }
});

test('parseLocalGodEyeCommand maps tactical phrases to executable actions', () => {
  const flirTokyo = parseLocalGodEyeCommand('FLIR Tokyo');
  assert.ok(flirTokyo.actions.some((a) => a.type === 'set_visual_style' && a.style === 'thermal'));
  assert.ok(flirTokyo.actions.some((a) => a.type === 'fly_to_location'));

  const pilotMil = parseLocalGodEyeCommand('Pilot nearest military jet');
  assert.ok(pilotMil.actions.some((a) => a.type === 'track_nearest' && a.domain === 'military'));
  assert.ok(pilotMil.actions.some((a) => a.type === 'control_cockpit' && a.mode === 'pilot'));

  const sonar = parseLocalGodEyeCommand('Enable sonar sweep');
  assert.ok(sonar.actions.some((a) => a.type === 'set_cyber_sonar' && a.enabled === true));

  const cables = parseLocalGodEyeCommand('Show submarine cables');
  assert.ok(cables.actions.some((a) => a.type === 'set_layer_visibility' && a.layer === 'cables' && a.visible === true));

  const radio = parseLocalGodEyeCommand('Play radio');
  assert.ok(radio.actions.some((a) => a.type === 'control_radio' && a.action === 'play'));

  const reset = parseLocalGodEyeCommand('Reset globe');
  assert.ok(reset.actions.some((a) => a.type === 'zoom_to_globe'));
});

test('SUBMARINE_CABLES corridors contain valid global coordinates and interpolate smoothly', () => {
  assert.ok(SUBMARINE_CABLES.length >= 10);
  for (const cable of SUBMARINE_CABLES) {
    assert.ok(cable.coords.length >= 2);
    for (const [lat, lon] of cable.coords) {
      assert.ok(lat >= -90 && lat <= 90, `${cable.id} invalid lat`);
      assert.ok(lon >= -180 && lon <= 180, `${cable.id} invalid lon`);
    }
    const pts = interpolateCablePath(cable.coords, 6);
    assert.equal(pts.length, (cable.coords.length - 1) * 6 + 1);
    assert.ok(pts.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)));
  }
});

test('geoTelemetry MGRS, GSD/ONA, direct coordinate parser, and share hash work accurately', () => {
  const mgrs = latLonToMgrs(35.6762, 139.6503, 4);
  assert.match(mgrs, /^\d{2}[A-Z] [A-Z]{2} \d{4} \d{4}$/);

  const gsd = computeGsdLabel(10000);
  assert.match(gsd, /^\d+(?:\.\d+)?\s+(?:M|KM)\/PX$/);
  const ona = computeOnaLabel(-32);
  assert.equal(ona, '58.0°');

  const parsedPair = parseDirectCoordinateQuery('35.6762, 139.6503');
  assert.ok(parsedPair && Math.abs(parsedPair.lat - 35.6762) < 1e-6 && Math.abs(parsedPair.lon - 139.6503) < 1e-6);

  const parsedGeo = parseDirectCoordinateQuery('geo:39.7392,-104.9903');
  assert.ok(parsedGeo && Math.abs(parsedGeo.lat - 39.7392) < 1e-6 && Math.abs(parsedGeo.lon - -104.9903) < 1e-6);

  assert.equal(parseDirectCoordinateQuery('not a coordinate'), null);
  assert.equal(parseDirectCoordinateQuery('95.0, 200.0'), null);

  const sampleState = {
    lat: 35.6762,
    lon: 139.6503,
    distance: 2.35,
    style: 'thermal' as const,
    hudStyle: 'vault' as const,
    hudVariant: 'minimal' as const,
    scope: true,
    sonar: true,
    det: false,
  };
  const hash = encodeGodEyeShareHash(sampleState);
  const decoded = decodeGodEyeShareHash(hash);
  assert.ok(decoded);
  assert.ok(Math.abs((decoded?.lat ?? 0) - 35.6762) < 1e-3);
  assert.ok(Math.abs((decoded?.lon ?? 0) - 139.6503) < 1e-3);
  assert.ok(Math.abs((decoded?.distance ?? 0) - 2.35) < 1e-2);
  assert.equal(decoded?.style, 'thermal');
  assert.equal(decoded?.hudStyle, 'vault');
  assert.equal(decoded?.hudVariant, 'minimal');
  assert.equal(decoded?.scope, true);
  assert.equal(decoded?.sonar, true);
  assert.equal(decoded?.det, false);

  const dist = haversineKm(0, 0, 0, 1);
  assert.ok(Math.abs(dist - 111.19) < 0.2);

  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(0.5), 0.5);
  assert.equal(easeInOutCubic(1), 1);

  assert.equal(DEFAULT_SCENE_SHOTS.length, 4);

  // Great-circle subdivision keeps long submarine cable hops curved on the sphere
  const shortArc = subdivideGreatCircle(10, 20, 11, 21, 4);
  assert.equal(shortArc.length, 2);

  const longArc = subdivideGreatCircle(-4.86, -31.65, -34.23, 18.04, 4);
  assert.ok(longArc.length >= 10, `expected smooth arc, got ${longArc.length} points`);
  assert.ok(Math.abs(longArc[0][0] - -4.86) < 1e-4 && Math.abs(longArc[0][1] - -31.65) < 1e-4);
  assert.ok(
    Math.abs(longArc[longArc.length - 1][0] - -34.23) < 1e-4 &&
      Math.abs(longArc[longArc.length - 1][1] - 18.04) < 1e-4
  );

  // Antimeridian jumps return empty to prevent wrap lines across the globe
  assert.deepEqual(subdivideGreatCircle(10, 175, 10, -175, 4), []);

  // Viewport-fit camera distance pulls back on portrait mobile without exceeding clamp
  assert.equal(computeIdealGlobeDistance(16 / 9), 3.05);
  assert.ok(computeIdealGlobeDistance(390 / 620) > 4.2);
  assert.ok(computeIdealGlobeDistance(0.1) <= 6.2);

  // Sector fusion counts live tracks, quakes, fires, airports, and datacenters within radius
  assert.equal(computeSectorRadiusKm(1000), 650);
  const fusion = countEntitiesInSector(35.68, 139.65, 500, {
    tracks: [
      { lat: 35.7, lng: 139.7, type: 'flight', military: true },
      { lat: 35.5, lng: 139.8, type: 'flight', military: false },
      { lat: 35.4, lng: 139.9, type: 'vessel' },
      { lat: 10.0, lng: 10.0, type: 'flight', military: true },
    ],
    quakes: [{ lat: 36.0, lng: 140.0 }],
    fires: [{ lat: 35.8, lng: 139.2 }],
    airports: [{ lat: 35.55, lon: 139.78 }],
    datacenters: [{ lat: 35.69, lon: 139.75 }],
  });
  assert.equal(fusion.military, 1);
  assert.equal(fusion.flights, 1);
  assert.equal(fusion.vessels, 1);
  assert.equal(fusion.quakes, 1);
  assert.equal(fusion.fires, 1);
  assert.equal(fusion.airports, 1);
  assert.equal(fusion.datacenters, 1);
});
