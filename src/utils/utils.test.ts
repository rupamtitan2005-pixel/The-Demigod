import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compassDirection,
  decimalToDMS,
  dmsToDecimal,
  haversineDistanceKm,
  initialBearingDeg,
  isValidLatLng,
  midpointLatLng,
  toGridLocator,
} from './geo';
import { buildOsintPivots, classifyPivotInput, parseEmailHeaders } from './forensics';
import { getAdmiraltyCode, getAdmiraltyTone } from './admiralty';
import {
  buildWordDocumentHtml,
  computeWeightedScore,
  countByEvidenceClass,
  escapeCsvCell,
  parseGeoJsonToPins,
  pinsAndOverlaysToGeoJson,
  researchItemsToBibtex,
  rowsToCsv,
} from './research';

test('geo conversions round-trip accurately', () => {
  assert.equal(isValidLatLng(51.9542, 4.0226), true);
  assert.equal(isValidLatLng(99, 4.0226), false);

  const dms = decimalToDMS(51.9542, 'lat');
  assert.match(dms, /^51° 57' 15\.\d{2}" N$/);

  const dec = dmsToDecimal(51, 57, 15.12, 'N');
  assert.ok(Math.abs(dec - 51.9542) < 0.0001);

  const south = dmsToDecimal(33, 52, 7.68, 'S');
  assert.ok(south < 0);
});

test('geo distance, bearing, midpoint, and grid locator', () => {
  const rotterdam = { lat: 51.9542, lng: 4.0226 };
  const europoort = { lat: 51.9384, lng: 4.1391 };

  const dist = haversineDistanceKm(rotterdam, europoort);
  assert.ok(dist > 7.5 && dist < 9.0, `Expected ~8.2 km, got ${dist}`);

  const brng = initialBearingDeg(rotterdam, europoort);
  assert.ok(brng > 95 && brng < 110, `Expected ESE bearing, got ${brng}`);
  assert.equal(compassDirection(brng), 'ESE');

  const mid = midpointLatLng(rotterdam, europoort);
  assert.ok(mid.lat < rotterdam.lat && mid.lat > europoort.lat);

  const grid = toGridLocator(51.9542, 4.0226);
  assert.equal(grid.length, 6);
  assert.match(grid, /^[A-X]{2}\d{2}[a-x]{2}$/);
});

test('email header forensics extracts auth verdicts, hops, and IPs', () => {
  const raw = [
    'Return-Path: <bounce@sender.example>',
    'Received: from mail.relay-two.example (mail.relay-two.example [198.51.100.22])',
    '  by mx.desk.example with ESMTPS id abc123; Tue, 24 Dec 2026 14:22:01 +0000',
    'Received: from origin.sender.example ([203.0.113.10])',
    '  by mail.relay-two.example with SMTP; Tue, 24 Dec 2026 14:21:40 +0000',
    'Authentication-Results: mx.desk.example; spf=pass dkim=pass dmarc=fail',
    'From: Logistics Notice <notice@sender.example>',
    'To: analyst@desk.example',
    'Subject: Revised Berth Schedule',
    'Date: Tue, 24 Dec 2026 14:21:38 +0000',
    '',
    'Body text ignored by header parser.',
  ].join('\r\n');

  const parsed = parseEmailHeaders(raw);
  assert.equal(parsed.from, 'Logistics Notice <notice@sender.example>');
  assert.equal(parsed.subject, 'Revised Berth Schedule');
  assert.equal(parsed.authResults.spf, 'pass');
  assert.equal(parsed.authResults.dkim, 'pass');
  assert.equal(parsed.authResults.dmarc, 'fail');
  assert.equal(parsed.hops.length, 2);
  assert.equal(parsed.hops[0].fromHost, 'origin.sender.example');
  assert.equal(parsed.hops[1].fromHost, 'mail.relay-two.example');
  assert.deepEqual(parsed.uniqueIps.sort(), ['198.51.100.22', '203.0.113.10']);
});

test('OSINT pivot classifier handles domains, IPs, emails, and handles', () => {
  assert.equal(classifyPivotInput('https://example.org/path'), 'domain');
  assert.equal(classifyPivotInput('203.0.113.42'), 'ip');
  assert.equal(classifyPivotInput('analyst@agency.example'), 'email');
  assert.equal(classifyPivotInput('harbor_watch'), 'username');

  const domPivots = buildOsintPivots('https://Example.org/about');
  assert.equal(domPivots.type, 'domain');
  assert.equal(domPivots.target, 'example.org');
  assert.ok(domPivots.links.length >= 4);
  assert.ok(domPivots.links.every((l) => l.url.startsWith('https://')));
});

test('Admiralty grading code and tone mapping', () => {
  assert.equal(getAdmiraltyCode('A', '1'), 'A1');
  assert.equal(getAdmiraltyTone('A', '1'), 'strong');
  assert.equal(getAdmiraltyTone('B', '2'), 'strong');
  assert.equal(getAdmiraltyTone('C', '3'), 'moderate');
  assert.equal(getAdmiraltyTone('D', '5'), 'caution');
  assert.equal(getAdmiraltyTone('F', '6'), 'unknown');
});

test('GeoJSON export and import round-trips pins cleanly and rejects invalid input', () => {
  const fc = pinsAndOverlaysToGeoJson(
    [
      {
        id: 'p1',
        caseId: 'c1',
        title: 'Thimphu Hub',
        category: 'Diplomatic',
        lat: 27.4728,
        lng: 89.639,
        notes: 'Capital reference pin',
        capturedAt: '2026-12-24',
        confidence: 'Verified',
        addedById: 'a1',
      },
    ],
    [
      {
        id: 'o1',
        caseId: 'c1',
        title: 'Watch AOI',
        type: 'circle',
        points: [{ lat: 27.4728, lng: 89.639 }],
        radiusMeters: 3000,
        notes: 'AOI circle',
        color: '#0F4C5C',
      },
    ]
  );

  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, 2);

  const imported = parseGeoJsonToPins(JSON.stringify(fc), 'case-imported');
  assert.equal(imported.error, undefined);
  assert.equal(imported.pins.length, 1);
  assert.equal(imported.pins[0].title, 'Thimphu Hub');
  assert.equal(imported.pins[0].category, 'Diplomatic');
  assert.equal(imported.pins[0].caseId, 'case-imported');

  const bad = parseGeoJsonToPins('{not-json', 'case-1');
  assert.ok(bad.error);
});

test('CSV, BibTeX, Word HTML escaping and exports', () => {
  assert.equal(escapeCsvCell('a, "b"'), '"a, ""b"""');
  const csv = rowsToCsv(['Name', 'Note'], [['Bhutan', 'Hydro, exports']]);
  assert.equal(csv, 'Name,Note\r\nBhutan,"Hydro, exports"');

  const bib = researchItemsToBibtex([
    {
      id: 'r1',
      title: 'Bhutan Hydro Note',
      projectTag: 'Bhutan',
      itemType: 'Note',
      evidenceClass: 'Verified fact',
      facts: 'f',
      assumptions: 'a',
      competingExplanations: [],
      unansweredQuestion: '',
      sourceUrl: 'https://data.worldbank.org/',
      citationAuthor: 'World Bank',
      citationYear: '2026',
      tags: ['energy'],
      createdAt: '',
      updatedAt: '',
    },
  ]);
  assert.match(bib, /^@misc\{bhutan_hydro_note_2026_1,/);
  assert.match(bib, /url = \{https:\/\/data\.worldbank\.org\/\}/);

  const doc = buildWordDocumentHtml('Report <Draft>', [{ heading: 'Overview', body: 'Line 1\nLine 2' }]);
  assert.match(doc, /Report &lt;Draft&gt;/);
  assert.match(doc, /Line 1<br\/>Line 2/);
});

test('evidence class counts and weighted framework score', () => {
  const counts = countByEvidenceClass([
    { evidenceClass: 'Verified fact' },
    { evidenceClass: 'Verified fact' },
    { evidenceClass: 'Hypothesis' },
  ]);
  assert.equal(counts['Verified fact'], 2);
  assert.equal(counts['Hypothesis'], 1);
  assert.equal(counts['Unverified claim'], 0);

  const score = computeWeightedScore(
    [
      { id: 'c1', label: 'A', weight: 60 },
      { id: 'c2', label: 'B', weight: 40 },
    ],
    { c1: 5, c2: 2.5 }
  );
  assert.equal(score, 80);
});
