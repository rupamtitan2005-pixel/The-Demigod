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
  buildGoogleEarthUrl,
  buildWordDocumentHtml,
  computeWeightedScore,
  countByEvidenceClass,
  escapeCsvCell,
  parseGeoJsonToPins,
  pinsAndOverlaysToGeoJson,
  pinsAndOverlaysToKml,
  researchItemsToBibtex,
  rowsToCsv,
  zoomToEarthDistanceMeters,
} from './research';
import {
  buildClubMemberCards,
  filterClubMembers,
  sanitizeClubMemberDraft,
  sortClubMembers,
} from './club';
import { INITIAL_WORKSPACE_STATE } from '../data/seedData';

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

test('Google Earth URL builder and KML 2.2 exporter escape XML and clamp bounds', () => {
  const dist = zoomToEarthDistanceMeters(12);
  assert.ok(dist > 5000 && dist < 30000, `Unexpected zoom distance: ${dist}`);

  const url = buildGoogleEarthUrl(51.9542, 4.0226, { zoom: 13, headingDeg: -45, tiltDeg: 45 });
  assert.match(url, /^https:\/\/earth\.google\.com\/web\/@51\.954200,4\.022600,0a,\d+d,35y,315h,45t,0r$/);

  const clamped = buildGoogleEarthUrl(120, -250, { tiltDeg: 120 });
  assert.match(clamped, /^https:\/\/earth\.google\.com\/web\/@90\.000000,-180\.000000,/);
  assert.match(clamped, /,80t,0r$/);

  const kml = pinsAndOverlaysToKml(
    [
      {
        id: 'p1',
        caseId: 'c1',
        title: 'Port <Alpha> & Berth "1"',
        category: 'Maritime',
        lat: 51.9542,
        lng: 4.0226,
        notes: 'Check crane activity <24h>',
        capturedAt: '2026-12-25',
        confidence: 'Verified',
        addedById: 'a1',
      },
    ],
    [
      {
        id: 'o1',
        caseId: 'c1',
        title: 'Harbor AOI',
        type: 'circle',
        points: [{ lat: 51.9542, lng: 4.0226 }],
        radiusMeters: 2000,
        notes: 'Perimeter circle',
        color: '#0F4C5C',
      },
      {
        id: 'o2',
        caseId: 'c1',
        title: 'Transit Corridor',
        type: 'corridor',
        points: [
          { lat: 51.9542, lng: 4.0226 },
          { lat: 51.9384, lng: 4.1391 },
        ],
        notes: 'Channel route',
        color: '#D97706',
      },
    ],
    'Desk <Export>'
  );

  assert.match(kml, /<kml xmlns="http:\/\/www\.opengis\.net\/kml\/2\.2">/);
  assert.match(kml, /<name>Desk &lt;Export&gt;<\/name>/);
  assert.match(kml, /Port &lt;Alpha&gt; &amp; Berth &quot;1&quot;/);
  assert.match(kml, /<Polygon>/);
  assert.match(kml, /<LineString>/);
  assert.match(kml, /<coordinates>4\.022600,51\.954200,0<\/coordinates>/);
});

test('buildReportPdf generates valid multi-page PDF document', async () => {
  const { buildReportPdf } = await import('./pdf');
  const longBody = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: Multi-source analytical finding with verified citation reference and context for Meridian Desk strategic assessment.`).join('\n');
  const doc = buildReportPdf('Test Dossier Report', [
    { heading: '01. Executive Overview', body: longBody },
    { heading: '02. Strategic Assessment', body: longBody },
  ]);
  assert.ok(doc.getNumberOfPages() >= 2, `Expected multi-page PDF, got ${doc.getNumberOfPages()}`);
  const output = doc.output('datauristring');
  assert.ok(output.startsWith('data:application/pdf;'), 'Expected PDF data URI output');
});

test('AI helper normalizers clamp unknown model values safely', async () => {
  const {
    normalizeConfidence,
    normalizeEvidenceClass,
    normalizeLevel,
    normalizeRiskDomain,
  } = await import('./ai');

  assert.equal(normalizeConfidence('High confidence'), 'High');
  assert.equal(normalizeConfidence('LOW'), 'Low');
  assert.equal(normalizeConfidence('unclear'), 'Moderate');

  assert.equal(normalizeEvidenceClass('verified fact'), 'Verified fact');
  assert.equal(normalizeEvidenceClass('unknown label'), 'Analytical inference');

  assert.equal(normalizeRiskDomain('maritime'), 'Maritime');
  assert.equal(normalizeRiskDomain('unknown'), 'Economic');

  assert.equal(normalizeLevel('High exposure'), 'High');
  assert.equal(normalizeLevel('low risk'), 'Low');
  assert.equal(normalizeLevel('medium'), 'Moderate');
});

test('comms conference room builder and language registry', async () => {
  const {
    buildConferenceRoomId,
    buildConferenceRoomUrl,
    TRANSLATION_LANGUAGES,
  } = await import('./ai');

  assert.ok(TRANSLATION_LANGUAGES.length >= 15);
  const id = buildConferenceRoomId('CASE 2026 / Alpha!');
  assert.match(id, /^MeridianDesk-/);
  const url = buildConferenceRoomUrl(id);
  assert.ok(url.includes(`callRoom=${encodeURIComponent(id)}`));
  const audioUrl = buildConferenceRoomUrl(id, true);
  assert.ok(audioUrl.includes('callMode=call'));
});

test('analytics freshness, reliability, contradiction detection, and network metrics', async () => {
  const {
    assessSourceFreshness,
    buildMaritimeAndInfraSummary,
    computeEvidenceReliabilityScore,
    computeNetworkCentrality,
    detectContradictions,
    formatProvenanceCitation,
  } = await import('./analytics');

  const now = Date.parse('2026-12-26T00:00:00Z');
  assert.equal(assessSourceFreshness('2026-12-20', now).label, 'Fresh');
  assert.equal(assessSourceFreshness('2026-10-20', now).label, 'Aging');
  assert.equal(assessSourceFreshness('2025-01-01', now).label, 'Stale');
  assert.equal(assessSourceFreshness('', now).label, 'Undated');

  const relHigh = computeEvidenceReliabilityScore('Verified fact', 'https://example.org/report', {
    label: 'Fresh',
    ageDays: 5,
    tone: 'emerald',
  });
  assert.equal(relHigh.band, 'High');
  assert.ok(relHigh.score >= 95);

  const items = [
    {
      id: 'r1',
      title: 'Port Throughput Forecast',
      countryId: 'nl',
      projectTag: 'Rotterdam',
      itemType: 'Note' as const,
      evidenceClass: 'Multiple-source corroboration' as const,
      facts: 'Container throughput is increasing steadily across terminals.',
      assumptions: 'Stable berth capacity.',
      competingExplanations: [],
      unansweredQuestion: '',
      sourceUrl: 'https://example.org/a',
      citationAuthor: 'The Demigod',
      citationYear: '2026',
      tags: ['port', 'maritime'],
      createdAt: '2026-12-20',
      updatedAt: '2026-12-20',
    },
    {
      id: 'r2',
      title: 'Port Throughput Audit',
      countryId: 'nl',
      projectTag: 'Rotterdam',
      itemType: 'Note' as const,
      evidenceClass: 'Single-source reporting' as const,
      facts: 'Container throughput shows sharp decline due to delays.',
      assumptions: 'Congestion persists.',
      competingExplanations: [],
      unansweredQuestion: '',
      sourceUrl: 'https://example.org/b',
      citationAuthor: 'Desk Analyst',
      citationYear: '2026',
      tags: ['port', 'maritime'],
      createdAt: '2026-12-22',
      updatedAt: '2026-12-22',
    },
  ];
  assert.match(formatProvenanceCitation(items[0]), /The Demigod \(2026\)/);
  const contradictions = detectContradictions(items);
  assert.ok(contradictions.length >= 1, 'Expected contradiction between increasing and decline');
  assert.equal(contradictions[0].severity, 'High');

  const metrics = computeNetworkCentrality(
    [
      { id: 'e1', caseId: 'c1', name: 'Hub Co', type: 'Organization', notes: '', x: 0, y: 0 },
      { id: 'e2', caseId: 'c1', name: 'Port A', type: 'Location', notes: '', x: 0, y: 0 },
      { id: 'e3', caseId: 'c1', name: 'Lone Node', type: 'Person', notes: '', x: 0, y: 0 },
    ],
    [{ id: 'l1', caseId: 'c1', fromId: 'e1', toId: 'e2', relationship: 'operates', confidence: 'Confirmed' }]
  );
  assert.equal(metrics.nodeCount, 3);
  assert.equal(metrics.edgeCount, 1);
  assert.equal(metrics.isolatedCount, 1);
  assert.equal(metrics.topHubs[0].id, 'e1');

  const summary = buildMaritimeAndInfraSummary([
    {
      id: 'p1',
      caseId: 'c1',
      title: 'Pier 1',
      category: 'Maritime',
      lat: 1,
      lng: 1,
      notes: '',
      capturedAt: '2026-12-25',
      confidence: 'Verified',
      addedById: 'a1',
    },
  ]);
  assert.equal(summary.maritimeCount, 1);
  assert.equal(summary.totalTrackedSites, 1);
});

test('Web Crypto encrypted backup round-trips and rejects wrong passphrase', async () => {
  const { decryptWorkspaceBackup, encryptWorkspaceBackup, sha256Hex } = await import('./crypto');

  const hashA = await sha256Hex('meridian-test');
  const hashB = await sha256Hex('meridian-test');
  assert.equal(hashA, hashB);
  assert.equal(hashA.length, 64);

  const payload = JSON.stringify({ secret: 'case-alpha-123', count: 4 });
  const env = await encryptWorkspaceBackup(payload, 'correct-horse-battery');
  assert.equal(env.format, 'meridian-encrypted-backup');
  assert.equal(env.cipher, 'AES-256-GCM');

  const restored = await decryptWorkspaceBackup(JSON.stringify(env), 'correct-horse-battery');
  assert.equal(restored, payload);

  await assert.rejects(
    () => decryptWorkspaceBackup(JSON.stringify(env), 'wrong-passphrase'),
    /Decryption failed/
  );
});

test('cloudSlices partitions, strips undefined deeply, and merges safely', async () => {
  const {
    computeSliceDigests,
    mergeSlicesIntoWorkspace,
    partitionWorkspaceSlices,
    SLICE_KEYS,
    stripUndefinedDeep,
  } = await import('./cloudSlices');
  const { INITIAL_WORKSPACE_STATE } = await import('../data/seedData');

  const cleaned = stripUndefinedDeep({ a: 1, b: undefined, nested: { c: 'ok', d: undefined }, arr: [1, undefined, 2] });
  assert.deepEqual(cleaned, { a: 1, nested: { c: 'ok' }, arr: [1, 2] });

  const slices = partitionWorkspaceSlices(INITIAL_WORKSPACE_STATE);
  assert.equal(Object.keys(slices).length, SLICE_KEYS.length);
  const digests = computeSliceDigests(slices);
  assert.ok(digests.cases.length > 10);

  const modified = {
    ...INITIAL_WORKSPACE_STATE,
    activeCaseId: 'case-override',
  };
  const remote = partitionWorkspaceSlices(modified);
  const merged = mergeSlicesIntoWorkspace(INITIAL_WORKSPACE_STATE, { meta: remote.meta });
  assert.equal(merged.activeCaseId, 'case-override');
  assert.equal(merged.countries.length, INITIAL_WORKSPACE_STATE.countries.length);
});

test('media utility builds HD constraints, classifies errors, and computes RMS level', async () => {
  const {
    buildAudioConstraints,
    buildFallbackVideoConstraints,
    buildVideoConstraints,
    classifyMediaError,
    computeRmsLevel,
    formatTrackStats,
  } = await import('./media');

  const audio = buildAudioConstraints('mic-123');
  assert.equal(audio.echoCancellation, true);
  assert.equal(audio.noiseSuppression, true);
  assert.equal(audio.autoGainControl, true);
  assert.deepEqual(audio.deviceId, { exact: 'mic-123' });

  const hd = buildVideoConstraints('1080p');
  assert.deepEqual(hd.width, { ideal: 1920, max: 1920 });
  assert.equal(hd.facingMode, 'user');

  const fb = buildFallbackVideoConstraints('cam-1');
  assert.deepEqual(fb.width, { ideal: 640 });

  assert.equal(classifyMediaError({ name: 'NotAllowedError' }).retryWithFallback, false);
  assert.equal(classifyMediaError({ name: 'OverconstrainedError' }).retryWithFallback, true);
  assert.match(classifyMediaError({ name: 'NotReadableError' }).title, /busy/i);

  assert.equal(computeRmsLevel(new Uint8Array([128, 128, 128, 128])), 0);
  const loud = computeRmsLevel(new Uint8Array([200, 56, 200, 56]));
  assert.ok(loud >= 80 && loud <= 100, `Expected high RMS level, got ${loud}`);

  assert.equal(formatTrackStats({ width: 1280, height: 720, frameRate: 29.97 }), '1280×720 · 30 fps');
});

test('speech helpers chunk long text, pick best voice, resolve locales, and classify errors', async () => {
  const {
    findLocaleByLanguageLabel,
    formatSpeechError,
    isSpeechRecognitionFatal,
    pickBestVoice,
    resolveSpeechLocale,
    splitIntoSpeechChunks,
  } = await import('./speech');

  const longText =
    'First briefing sentence provides key maritime context. Second sentence describes transit delays across the southern corridor. Third sentence evaluates regional supply chain impact over the next two quarters.';
  const chunks = splitIntoSpeechChunks(longText, 90);
  assert.ok(chunks.length >= 2, 'Expected long text to split into multiple chunks');
  assert.ok(chunks.every((c) => c.length <= 90), 'Expected each chunk to obey maxChars');
  assert.deepEqual(splitIntoSpeechChunks('   '), []);

  const voices = [
    { name: 'System English', lang: 'en-US', localService: true } as SpeechSynthesisVoice,
    { name: 'Google हिन्दी', lang: 'hi-IN', localService: false } as SpeechSynthesisVoice,
    { name: 'Legacy Hindi', lang: 'hi-IN', localService: true } as SpeechSynthesisVoice,
  ];
  assert.equal(pickBestVoice(voices, 'hi-IN')?.name, 'Google हिन्दी');
  assert.equal(pickBestVoice(voices, 'hi-IN', 'Legacy Hindi')?.name, 'Legacy Hindi');
  assert.equal(pickBestVoice(voices, 'ja-JP'), null);

  assert.equal(resolveSpeechLocale('hi', 'en-GB'), 'hi-IN');
  assert.equal(resolveSpeechLocale('auto', 'fr-FR'), 'fr-FR');
  assert.equal(findLocaleByLanguageLabel('Spanish'), 'es-ES');
  assert.equal(findLocaleByLanguageLabel('UnknownLang', 'en-US'), 'en-US');

  assert.equal(isSpeechRecognitionFatal('not-allowed'), true);
  assert.equal(isSpeechRecognitionFatal('no-speech'), false);
  assert.match(formatSpeechError('audio-capture'), /microphone/i);
});

test('audioRecorder normalizes MIME types cleanly for server transcription', async () => {
  const { normalizeAudioMimeType } = await import('./audioRecorder');
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp4; codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/ogg;codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType(''), 'audio/webm');
});

test('governance enforces verified owner email rupamtitan2005@gmail.com and sanitizes requests', async () => {
  const {
    buildOwnerMailtoUrl,
    getAccessIdentityLabel,
    isOwnerUser,
    OWNER_DISPLAY_NAME,
    OWNER_EMAIL,
    parseRequestPayload,
    sanitizeRequestDraft,
  } = await import('./governance');

  assert.equal(OWNER_EMAIL, 'rupamtitan2005@gmail.com');
  assert.equal(OWNER_DISPLAY_NAME, 'The Demigod');
  assert.equal(isOwnerUser(null), false);
  assert.equal(isOwnerUser({ email: 'rupamtitan2005@gmail.com', emailVerified: false }), false);
  assert.equal(isOwnerUser({ email: 'other@example.com', emailVerified: true }), false);
  assert.equal(isOwnerUser({ email: 'RupamTitan2005@GMAIL.com', emailVerified: true }), true);
  assert.match(
    getAccessIdentityLabel({ email: 'rupamtitan2005@gmail.com', emailVerified: true }),
    /The Demigod/
  );

  const clean = sanitizeRequestDraft({
    actionType: 'delete',
    entityType: 'Case',
    targetLabel: 'MD-2026-024',
    summary: 'Delete case',
    operation: 'delete-case;$1',
    payload: { caseId: 'case-1' },
  });
  assert.equal(clean.operation, 'deletecase1');
  assert.deepEqual(parseRequestPayload(clean.payloadJson), { caseId: 'case-1' });
  assert.deepEqual(parseRequestPayload('not-json'), {});
  assert.deepEqual(parseRequestPayload('[1,2,3]'), {});

  assert.throws(() =>
    sanitizeRequestDraft({
      actionType: 'add',
      entityType: 'Bulk',
      targetLabel: 'Huge',
      summary: 'Oversized payload',
      operation: 'addBulk',
      payload: { blob: 'x'.repeat(35000) },
    })
  );

  const mailto = buildOwnerMailtoUrl({
    requesterName: 'Alice',
    requesterEmail: 'alice@example.com',
    actionType: 'edit',
    entityType: 'Country',
    targetLabel: 'Japan',
    summary: 'Update overview',
  });
  assert.ok(mailto.startsWith('mailto:rupamtitan2005@gmail.com?'));
  assert.match(mailto, /EDIT/);
});

test('intelEngines covers advanced country assessment, semantic passage search, CSV parsing, warnings, graph path, and HTML publication export', async () => {
  const {
    buildPublicationHtml,
    computeAdvancedCountryAssessment,
    findShortestEntityPath,
    inferWarningCategory,
    parseCsvTable,
    semanticPassageSearch,
  } = await import('./intelEngines');
  const { INITIAL_WORKSPACE_STATE } = await import('../data/seedData');

  const country = INITIAL_WORKSPACE_STATE.countries[0];
  const assessment = computeAdvancedCountryAssessment(
    country,
    INITIAL_WORKSPACE_STATE.countries,
    INITIAL_WORKSPACE_STATE.timelineEvents,
    INITIAL_WORKSPACE_STATE.riskDependencies,
    INITIAL_WORKSPACE_STATE.alerts,
    INITIAL_WORKSPACE_STATE.pins
  );
  assert.ok(assessment.economicDependency.score >= 18 && assessment.economicDependency.score <= 95);
  assert.ok(assessment.forecastsWithRanges.length === 3);
  assert.ok(
    assessment.forecastsWithRanges.every(
      (f) => f.lowBound <= f.baseCase && f.baseCase <= f.highBound
    )
  );
  assert.ok(assessment.tradePartners.length >= 1);

  const hits = semanticPassageSearch(
    'hydropower exports energy dependency India Bhutan',
    INITIAL_WORKSPACE_STATE.researchItems
  );
  assert.ok(hits.length >= 1, 'Expected at least one ranked passage hit');
  assert.ok(hits[0].passage.length > 10);

  const table = parseCsvTable('Country,Export,Year\nBhutan,"Hydro, Power",2026\nSingapore,LNG,2026');
  assert.ok(table !== null);
  assert.deepEqual(table.headers, ['Country', 'Export', 'Year']);
  assert.equal(table.rows[0][1], 'Hydro, Power');

  assert.equal(inferWarningCategory('Energy grid', 'Hydropower output dip'), 'Energy disruption');
  assert.equal(inferWarningCategory('Port berth', 'Shipping lane delay'), 'Maritime disruption');
  assert.equal(inferWarningCategory('Policy update', 'Export tariff ban'), 'Government policy change');

  const path = findShortestEntityPath(
    'a',
    'c',
    [
      { id: 'a', caseId: 'c1', name: 'A', type: 'Country', notes: '', x: 0, y: 0 },
      { id: 'b', caseId: 'c1', name: 'B', type: 'Infrastructure', notes: '', x: 0, y: 0 },
      { id: 'c', caseId: 'c1', name: 'C', type: 'Company', notes: '', x: 0, y: 0 },
    ],
    [
      { id: 'l1', caseId: 'c1', fromId: 'a', toId: 'b', relationship: 'owns', confidence: 'Confirmed' },
      { id: 'l2', caseId: 'c1', fromId: 'b', toId: 'c', relationship: 'supplies', confidence: 'Assessed' },
    ]
  );
  assert.deepEqual(path, ['a', 'b', 'c']);

  const html = buildPublicationHtml(
    'Executive Brief <Test>',
    'Subtitle',
    [{ heading: '01. Summary', body: 'Line A\nLine B' }],
    {
      chartBars: [{ label: 'Risk Index', value: 62, maxValue: 100 }],
      bibliography: ['World Bank (2026). Open Data.'],
      statusLabel: 'Approved',
      reviewerLabel: 'The Demigod',
    }
  );
  assert.match(html, /Executive Brief &lt;Test&gt;/);
  assert.match(html, /<svg/);
  assert.match(html, /Source Bibliography/);
  assert.match(html, /The Demigod/);
});

test('club engine enriches Owner and user designations, computes activities, filters, and sorts', () => {
  const sanitized = sanitizeClubMemberDraft({
    displayName: '  Aria   Vance ',
    designation: 'Maritime Trade Economist',
    unit: 'Indo-Pacific Desk',
    clubTier: 'Senior Fellow',
    statusBadge: 'On Mission',
    bio: 'Tracks port bottlenecks and LNG shipping lanes.',
    specialties: 'LNG, Strait of Malacca, LNG, Sanctions',
  });
  assert.equal(sanitized.displayName, 'Aria Vance');
  assert.equal(sanitized.initials, 'AV');
  assert.deepEqual(sanitized.specialties, ['LNG', 'Strait of Malacca', 'Sanctions']);

  const { members, activities } = buildClubMemberCards({
    state: INITIAL_WORKSPACE_STATE,
    cloudMembers: [
      {
        id: 'uid-guest-1',
        uid: 'uid-guest-1',
        displayName: 'Aria Vance',
        designation: sanitized.designation,
        unit: sanitized.unit,
        clubTier: sanitized.clubTier,
        statusBadge: sanitized.statusBadge,
        bio: sanitized.bio,
        specialties: sanitized.specialties,
        initials: sanitized.initials,
        actionsCount: 4,
        joinedAtIso: '2026-10-01T00:00:00Z',
        lastActiveIso: '2026-12-26T01:00:00Z',
        isLiveAccount: true,
      },
    ],
    cloudActivities: [
      {
        id: 'act-1',
        actorId: 'uid-guest-1',
        actorName: 'Aria Vance',
        actorDesignation: 'Maritime Trade Economist',
        actionType: 'Added Risk Entry',
        target: 'Singapore LNG Corridor',
        detail: 'Documented seasonal freight surcharge exposure.',
        section: 'Analysis',
        timestampIso: '2026-12-26T01:30:00Z',
        source: 'cloud',
      },
    ],
    changeRequests: [],
  });

  assert.equal(members[0].clubTier, 'Owner');
  assert.equal(members[0].displayName, 'The Demigod');
  assert.ok(members.some((m) => m.displayName === 'Aria Vance' && m.metrics.totalActivityScore >= 5));
  assert.ok(activities.some((a) => a.id === 'act-1'));

  const filtered = filterClubMembers(members, 'malacca', 'Senior Fellow');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].displayName, 'Aria Vance');

  const sortedByActivity = sortClubMembers(members, 'activity');
  assert.ok(sortedByActivity[0].metrics.totalActivityScore >= sortedByActivity[sortedByActivity.length - 1].metrics.totalActivityScore);
});

test('Stage 2 engine computes ACH inconsistency scores, Bayesian posteriors, conclusion calibration, and Brier backtests', async () => {
  const {
    computeAchEvaluation,
    computeBacktestMetrics,
    cycleAchScore,
    evaluateConclusionRigor,
  } = await import('./stage2Engine');

  assert.equal(cycleAchScore('CC'), 'C');
  assert.equal(cycleAchScore('II'), 'N/A');
  assert.equal(cycleAchScore('N/A'), 'CC');

  const sampleMatrix = INITIAL_WORKSPACE_STATE.achMatrices![0];
  const achEval = computeAchEvaluation(sampleMatrix);
  assert.equal(achEval.hypotheses.length, 3);
  const posteriorSum = achEval.hypotheses.reduce((s, h) => s + h.posteriorPct, 0);
  assert.ok(Math.abs(posteriorSum - 100) <= 0.3, `Expected ~100% posterior sum, got ${posteriorSum}`);

  // H1 has zero inconsistencies and strongest CC alignment, so it must lead Bayesian posterior & least inconsistency
  assert.equal(achEval.leastInconsistentHypothesisId, 'h-1');
  assert.equal(achEval.leadingHypothesisId, 'h-1');
  const h1 = achEval.hypotheses.find((h) => h.hypothesisId === 'h-1')!;
  const h3 = achEval.hypotheses.find((h) => h.hypothesisId === 'h-3')!;
  assert.equal(h1.inconsistencyScore, 0);
  assert.ok(h3.inconsistencyScore >= 6);
  assert.ok(h1.posteriorPct > h3.posteriorPct);

  // Row ev-3 is C for all hypotheses => Non-Diagnostic
  assert.equal(achEval.rowDiagnosticity['ev-3'].label, 'Non-Diagnostic');
  assert.equal(achEval.rowDiagnosticity['ev-1'].label, 'High');

  // Conclusion overconfidence & corroboration checks
  const now = Date.parse('2026-12-26T00:00:00Z');
  const rigorOk = evaluateConclusionRigor(
    INITIAL_WORKSPACE_STATE.conclusions![1],
    INITIAL_WORKSPACE_STATE.researchItems,
    now
  );
  assert.equal(rigorOk.corroborationStatus, 'Corroborated');
  assert.equal(rigorOk.calibrationStatus, 'Well-Calibrated');

  const overconfidentConclusion = {
    ...INITIAL_WORKSPACE_STATE.conclusions![0],
    confidence: 'High' as const,
    probabilityPct: 88,
    supportingEvidence: [INITIAL_WORKSPACE_STATE.conclusions![0].supportingEvidence[1]],
  };
  const rigorWarn = evaluateConclusionRigor(
    overconfidentConclusion,
    INITIAL_WORKSPACE_STATE.researchItems,
    now
  );
  assert.equal(rigorWarn.corroborationStatus, 'Single-Source Warning');
  assert.equal(rigorWarn.calibrationStatus, 'Overconfident Warning');

  // Backtesting Brier score calculation
  const btSummary = computeBacktestMetrics(INITIAL_WORKSPACE_STATE.forecastBacktests!);
  assert.equal(btSummary.resolvedCount, 3);
  assert.equal(btSummary.pendingCount, 1);
  assert.equal(btSummary.hitRatePct, 100);
  assert.ok(btSummary.brierScore !== null && btSummary.brierScore > 0.05 && btSummary.brierScore < 0.12);
});

test('AI ACH helpers normalize scores, seed hypotheses/rows, merge unique rows, and patch cell scores', async () => {
  const {
    applyAiAchCellUpdates,
    buildAiAchSeedParts,
    mergeAiSuggestedAchRows,
    normalizeAchCellScore,
  } = await import('./stage2Engine');

  assert.equal(normalizeAchCellScore(' cc '), 'CC');
  assert.equal(normalizeAchCellScore('na'), 'N/A');
  assert.equal(normalizeAchCellScore('invalid'), 'N/A');

  const seeded = buildAiAchSeedParts(
    'ach-ai-1',
    {
      hypotheses: [
        { label: 'Capacity bottleneck', priorPct: 60 },
        { label: 'Demand spike', priorPct: 40 },
      ],
      starterRows: [
        {
          statement: 'Berth utilization at 96%',
          infoType: 'Report',
          credibility: 'H',
          sourceRef: 'Port Desk',
          cellScores: ['CC', 'I'],
        },
      ],
    },
    '2026-12-26'
  );
  assert.equal(seeded.hypotheses.length, 2);
  assert.equal(seeded.hypotheses[0].code, 'H1');
  assert.equal(seeded.evidenceRows.length, 1);
  assert.equal(seeded.evidenceRows[0].scores['ach-ai-1-h1'], 'CC');
  assert.equal(seeded.evidenceRows[0].scores['ach-ai-1-h2'], 'I');

  const baseMatrix = {
    id: 'ach-ai-1',
    title: 'Test Matrix',
    question: 'Cause?',
    updatedAt: '2026-12-26',
    hypotheses: seeded.hypotheses,
    evidenceRows: seeded.evidenceRows,
  };

  const merged = mergeAiSuggestedAchRows(
    baseMatrix,
    [
      {
        statement: 'Berth utilization at 96%', // duplicate should be skipped
        infoType: 'Report',
        credibility: 'H',
        sourceRef: 'Dup',
        cellScores: [{ hypCode: 'H1', score: 'C' }],
      },
      {
        statement: 'No customs overtime requests logged',
        infoType: 'Absence of Evidence',
        credibility: 'M',
        sourceRef: 'AIS/Customs',
        cellScores: [
          { hypCode: 'H1', score: 'II' },
          { hypCode: 'H2', score: 'C' },
        ],
      },
    ],
    '2026-12-26'
  );
  assert.equal(merged.evidenceRows.length, 2);
  assert.equal(merged.evidenceRows[1].infoType, 'Absence of Evidence');
  assert.equal(merged.evidenceRows[1].scores['ach-ai-1-h1'], 'II');

  const patched = applyAiAchCellUpdates(
    merged,
    [
      {
        rowId: merged.evidenceRows[0].id,
        cellScores: [
          { hypCode: 'H1', score: 'C' },
          { hypCode: 'H2', score: 'II' },
        ],
      },
    ],
    '2026-12-26'
  );
  assert.equal(patched.evidenceRows[0].scores['ach-ai-1-h1'], 'C');
  assert.equal(patched.evidenceRows[0].scores['ach-ai-1-h2'], 'II');
});

test('portable API dispatcher handles health, validation, and 404 consistently across Node/Vercel/Cloudflare', async () => {
  const { handleApiRequest } = await import('../../server/apiRoutes');

  const healthNoKey = await handleApiRequest({
    method: 'GET',
    pathname: '/api/health',
    query: {},
    body: {},
  });
  assert.equal(healthNoKey.status, 200);
  assert.deepEqual(healthNoKey.data, { ok: true, geminiConfigured: false });

  const healthWithKey = await handleApiRequest({
    method: 'GET',
    pathname: '/api/health/',
    query: {},
    body: {},
    apiKey: 'demo-real-key',
  });
  assert.equal(healthWithKey.status, 200);
  assert.deepEqual(healthWithKey.data, { ok: true, geminiConfigured: true });

  const badCountry = await handleApiRequest({
    method: 'GET',
    pathname: '/api/live/country',
    query: { iso: 'INVALID' },
    body: {},
  });
  assert.equal(badCountry.status, 400);

  const shortNews = await handleApiRequest({
    method: 'POST',
    pathname: '/api/intel/news',
    query: {},
    body: { query: 'ab' },
  });
  assert.equal(shortNews.status, 400);

  const missingRoute = await handleApiRequest({
    method: 'GET',
    pathname: '/api/does-not-exist',
    query: {},
    body: {},
  });
  assert.equal(missingRoute.status, 404);

  const { resolveVercelApiTarget } = await import('../../api/index');
  const rewritten = resolveVercelApiTarget('/api/index?__path=live/country&iso=JP', {
    __path: 'live/country',
    iso: 'JP',
  });
  assert.equal(rewritten.pathname, '/api/live/country');
  assert.deepEqual(rewritten.query, { iso: 'JP' });
});

test('iOS device detection catches iPhone, iPad, iPadOS desktop UA, and preserves iOS MP4 audio MIME fallback', async () => {
  const { isIOSDevice } = await import('../hooks/usePWAInstall');
  const { normalizeAudioMimeType } = await import('./audioRecorder');

  assert.equal(
    isIOSDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15', 'iPhone', 5),
    true
  );
  assert.equal(
    isIOSDevice('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15', 'iPad', 5),
    true
  );
  // iPadOS 13+ requests desktop site with MacIntel UA + multi-touch
  assert.equal(
    isIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 'MacIntel', 5),
    true
  );
  assert.equal(
    isIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36', 'MacIntel', 0),
    false
  );
  assert.equal(
    isIOSDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36', 'Linux armv8l', 5),
    false
  );

  assert.equal(normalizeAudioMimeType('', 'audio/mp4'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('video/mp4', 'audio/mp4'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/aac; codecs=mp4a.40.2', 'audio/mp4'), 'audio/aac');
});

test('geo projectPosition dead-reckoning preserves distance, tracks bearing, and respects bounds', async () => {
  const { projectPosition, haversineDistanceKm, isValidLatLng } = await import('./geo');

  const rotterdam = { lat: 51.9542, lng: 4.0226 };

  // Project 12 km East (bearing 90 deg)
  const projectedEast = projectPosition(rotterdam, 90, 12);
  assert.equal(isValidLatLng(projectedEast.lat, projectedEast.lng), true);
  assert.ok(projectedEast.lng > rotterdam.lng, 'Longitude must increase eastward');
  const distEast = haversineDistanceKm(rotterdam, projectedEast);
  assert.ok(Math.abs(distEast - 12) < 0.1, `Expected ~12 km, got ${distEast}`);

  // Project 25 km North (bearing 0 deg)
  const projectedNorth = projectPosition(rotterdam, 0, 25);
  assert.equal(isValidLatLng(projectedNorth.lat, projectedNorth.lng), true);
  assert.ok(projectedNorth.lat > rotterdam.lat, 'Latitude must increase northward');
  const distNorth = haversineDistanceKm(rotterdam, projectedNorth);
  assert.ok(Math.abs(distNorth - 25) < 0.1, `Expected ~25 km, got ${distNorth}`);

  // Project near antimeridian (Pacific ocean crossing)
  const fiji = { lat: -17.7134, lng: 178.065 };
  const crossed = projectPosition(fiji, 90, 300);
  assert.equal(isValidLatLng(crossed.lat, crossed.lng), true);
  assert.ok(crossed.lng < 0, 'Crossing antimeridian east should wrap to negative longitude in [-180, 180]');
});

test('AI country brief endpoint validates input and requires Gemini API key', async () => {
  const { handleApiRequest } = await import('../../server/apiRoutes');

  // Empty country name should be rejected with 400
  const emptyRes = await handleApiRequest({
    method: 'POST',
    pathname: '/api/ai/country-brief',
    query: {},
    body: { countryName: '' },
  });
  assert.equal(emptyRes.status, 400);

  // Missing API key should return 503 requiring key configuration
  const noKeyRes = await handleApiRequest({
    method: 'POST',
    pathname: '/api/ai/country-brief',
    query: {},
    body: { countryName: 'Japan', isoCode: 'JP', region: 'East Asia' },
  });
  assert.equal(noKeyRes.status, 503);
});

test('firebase module exports signInWithApple function for iOS / Apple ID authentication', async () => {
  const { signInWithApple } = await import('./firebase');
  assert.equal(typeof signInWithApple, 'function');
});

test('telemetry helpers filter by visibility, country, departure, landing, and parse route pairs', async () => {
  const {
    DEFAULT_ASSET_VISIBILITY,
    getAssetDomainKey,
    matchesAssetFilters,
    parseRoutePair,
    resolveGeoHub,
  } = await import('./telemetry');

  const sampleFlight = {
    id: 'flt-06A0B4',
    callsign: 'QTR1',
    type: 'Airborne' as const,
    military: false,
    verifiedLive: true,
    originCountry: 'Qatar',
    organization: 'Qatar Airways',
    aircraftOrVesselType: 'B788',
    destination: 'EGLL',
    routeLabel: 'OTHH-EGLL · Doha to London Heathrow',
    mission: 'OTHH-EGLL Doha LHR',
  };

  const sampleSat = {
    id: 'sat-25544',
    callsign: 'ISS (ZARYA)',
    type: 'Satellite' as const,
    verifiedLive: true,
    originCountry: 'International',
    mission: 'LEO Orbit',
  };

  assert.equal(getAssetDomainKey(sampleFlight), 'FLT');
  assert.equal(getAssetDomainKey(sampleSat), 'SAT');

  // Visibility toggle hides satellites cleanly
  assert.equal(
    matchesAssetFilters(
      sampleSat,
      { ...DEFAULT_ASSET_VISIBILITY, SAT: false },
      { query: '', country: '', departure: '', landing: '' }
    ),
    false
  );

  // Country + departure + landing matching
  assert.equal(
    matchesAssetFilters(sampleFlight, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: 'Qatar',
      departure: 'DOH',
      landing: 'London',
    }),
    true
  );

  assert.equal(
    matchesAssetFilters(sampleFlight, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: 'Japan',
      departure: '',
      landing: '',
    }),
    false
  );

  const hub = resolveGeoHub('delhi');
  assert.ok(hub && hub.code === 'VIDP');
  assert.deepEqual(parseRoutePair('OTHH-EGLL'), { originCode: 'OTHH', destinationCode: 'EGLL' });
  assert.deepEqual(parseRoutePair('invalid'), {});
});

test('telemetry AI and asset-details endpoints enforce validation and privacy notice', async () => {
  const { handleApiRequest } = await import('../../server/apiRoutes');

  const badSearch = await handleApiRequest({
    method: 'POST',
    pathname: '/api/ai/telemetry-search',
    query: {},
    body: { prompt: 'x' },
  });
  assert.equal(badSearch.status, 400);

  const noKeySearch = await handleApiRequest({
    method: 'POST',
    pathname: '/api/ai/telemetry-search',
    query: {},
    body: { prompt: 'flights from Delhi to London' },
  });
  assert.equal(noKeySearch.status, 503);

  const badDossier = await handleApiRequest({
    method: 'POST',
    pathname: '/api/ai/asset-dossier',
    query: {},
    body: { callsign: '' },
  });
  assert.equal(badDossier.status, 400);

  const vesselDetails = await handleApiRequest({
    method: 'GET',
    pathname: '/api/live/asset-details',
    query: { id: 'ves-123', callsign: 'MAERSK', type: 'vessel', mmsi: '219000123', dest: 'FIHEL' },
    body: {},
  });
  assert.equal(vesselDetails.status, 200);
  const vData = vesselDetails.data as { crewPrivacyNotice?: string; route?: { destinationLabel?: string } };
  assert.ok(vData.crewPrivacyNotice?.includes('not publicly broadcast'));
  assert.equal(vData.route?.destinationLabel, 'FIHEL');
});

test('daily Intel alert formatter escapes HTML, bounds SMS length, and hides secrets', async () => {
  const {
    formatIntelAlertEmail,
    formatIntelAlertSms,
    getAlertProviderConfig,
  } = await import('../../server/dailyIntelCron');
  const { handleApiRequest } = await import('../../server/apiRoutes');

  const sampleDispatch = {
    date: '2026-12-27',
    threatLevel: 'Elevated',
    headline: 'Red Sea shipping advisory & <script>alert(1)</script> CVE notice',
    executiveSummary: 'Two public advisories released affecting maritime logistics and border gateways.',
    categorizedItems: [
      {
        category: 'Cyber & Dark-Web Exposure',
        severity: 'High',
        basis: 'Verified Live Data',
        title: 'CISA KEV update <img src=x>',
        summary: 'Patched edge appliance vulnerability observed in active scanning.',
        source: 'CISA KEV',
      },
    ],
    priorityWatchpoints: ['Monitor Strait chokepoint transit logs'],
    confidenceNote: 'Compiled from public verified OSINT feeds.',
  };

  const sms = formatIntelAlertSms(sampleDispatch);
  assert.ok(sms.includes('MERIDIAN INTEL (2026-12-27)'));
  assert.ok(sms.includes('Threat: Elevated'));
  assert.ok(sms.length <= 440, `Expected bounded SMS length, got ${sms.length}`);

  const email = formatIntelAlertEmail(sampleDispatch);
  assert.match(email.subject, /Meridian Desk · Elevated/);
  assert.ok(!email.html.includes('<script>'), 'Expected HTML script tags to be escaped');
  assert.ok(email.html.includes('&lt;script&gt;'));
  assert.ok(email.text.includes('EXECUTIVE SUMMARY'));

  const cfg = getAlertProviderConfig({
    RESEND_API_KEY: 're_super_secret_value',
    OWNER_ALERT_PHONE: '+15551234567',
    TWILIO_ACCOUNT_SID: 'AC123',
    TWILIO_AUTH_TOKEN: 'tok',
    TWILIO_FROM_NUMBER: '+15550001111',
    AUTO_INTEL_HOUR_UTC: '6',
  });
  assert.equal(cfg.emailProvider, 'resend');
  assert.equal(cfg.smsProvider, 'twilio');
  assert.equal(cfg.ownerEmail, 'rupamtitan2005@gmail.com');
  assert.equal(cfg.scheduleHourUtc, 6);
  assert.ok(cfg.ownerPhoneMasked && !cfg.ownerPhoneMasked.includes('123'));
  assert.ok(!JSON.stringify(cfg).includes('re_super_secret_value'));

  const statusRes = await handleApiRequest({
    method: 'GET',
    pathname: '/api/alerts/status',
    query: {},
    body: {},
  });
  assert.equal(statusRes.status, 200);
  const sData = statusRes.data as { ownerEmail?: string; scheduleLabel?: string };
  assert.ok(typeof sData.ownerEmail === 'string' && sData.ownerEmail.includes('@'));
  assert.ok(sData.scheduleLabel?.includes('IST'));
});

test('satelliteFeeds resolves Esri, Sentinel-2, and NASA tiles with bounds and wrapping', async () => {
  const {
    getSatelliteFeedMeta,
    getUtcDateDaysAgo,
    resolveSatelliteTileUrl,
    SATELLITE_FEED_CATALOG,
  } = await import('./satelliteFeeds');

  assert.ok(SATELLITE_FEED_CATALOG.length >= 14);
  assert.equal(getUtcDateDaysAgo(1, new Date('2026-12-27T05:00:00Z')), '2026-12-26');
  assert.equal(getSatelliteFeedMeta('esri-world-imagery').provider, 'Esri / Maxar');

  const esriUrl = resolveSatelliteTileUrl({ feed: 'esri-world-imagery', zoom: 3, x: 4, y: 3 });
  assert.equal(
    esriUrl,
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/3/3/4'
  );

  // Horizontal antimeridian wrapping
  const wrapped = resolveSatelliteTileUrl({ feed: 'esri-clarity', zoom: 3, x: 9, y: 2 });
  assert.equal(
    wrapped,
    'https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/3/2/1'
  );

  // Sentinel-2 Cloudless 2024
  const s2 = resolveSatelliteTileUrl({ feed: 'eox-sentinel2-2024', zoom: 4, x: 8, y: 5 });
  assert.ok(s2.includes('s2cloudless-2024_3857') && s2.endsWith('/4/5/8.jpg'));

  // Out-of-range zoom or Y returns empty string
  assert.equal(resolveSatelliteTileUrl({ feed: 'nasa-black-marble', zoom: 12, x: 0, y: 0 }), '');
  assert.equal(resolveSatelliteTileUrl({ feed: 'esri-topo', zoom: 2, x: 0, y: 99 }), '');
  assert.equal(resolveSatelliteTileUrl({ feed: 'none', zoom: 2, x: 0, y: 0 }), '');
});

test('WebRTC room ID normalization and deterministic anti-glare role assignment', async () => {
  const { normalizeCallRoomId, buildConferenceRoomId } = await import('./ai');
  const { formatJoinRoomInput, isPolitePeer, shouldInitiateOffer } = await import('./webrtc');

  // Preserve numeric room codes identically across create, join, and invite links
  assert.equal(normalizeCallRoomId('482-910'), '482-910');
  assert.equal(normalizeCallRoomId('482910'), '482-910');
  assert.equal(buildConferenceRoomId(' 482 910 '), '482-910');
  assert.equal(formatJoinRoomInput('482910'), '482-910');
  // Never double-prefix MeridianDesk-
  assert.equal(normalizeCallRoomId('MeridianDesk-Command-Briefing'), 'MeridianDesk-Command-Briefing');

  // Anti-glare asymmetry invariant: strictly one peer initiates for any a !== b
  assert.notEqual(
    shouldInitiateOffer('peer-alpha', 'peer-beta'),
    shouldInitiateOffer('peer-beta', 'peer-alpha')
  );
  assert.equal(
    isPolitePeer('peer-alpha', 'peer-beta'),
    !shouldInitiateOffer('peer-alpha', 'peer-beta')
  );
  assert.equal(shouldInitiateOffer('peer-same', 'peer-same'), false);
});

test('Server WebRTC room signaling syncs peers, isolates rooms, and relays SDP offers/answers', async () => {
  const { resetRtcSignalingForTest } = await import('../../server/rtcSignaling');
  const { handleApiRequest } = await import('../../server/apiRoutes');

  resetRtcSignalingForTest();

  // Peer A joins room 482-910
  const joinA = await handleApiRequest({
    method: 'POST',
    pathname: '/api/rtc/join',
    query: {},
    body: {
      roomId: '482910',
      peerId: 'peer-a',
      displayName: 'Agent Alpha',
      inCall: true,
      callType: 'video',
      micEnabled: true,
      camEnabled: true,
    },
  });
  assert.equal(joinA.status, 200);

  // Peer B joins the same room with hyphenated code 482-910
  const joinB = await handleApiRequest({
    method: 'POST',
    pathname: '/api/rtc/join',
    query: {},
    body: {
      roomId: '482-910',
      peerId: 'peer-b',
      displayName: 'Agent Bravo',
      inCall: true,
      callType: 'voice',
      micEnabled: true,
      camEnabled: false,
    },
  });
  assert.equal(joinB.status, 200);
  const joinBData = joinB.data as { roomId: string; peers: Array<{ peerId: string }> };
  assert.equal(joinBData.roomId, '482-910');
  assert.equal(joinBData.peers.length, 2);

  // Peer C in a different room must be isolated
  await handleApiRequest({
    method: 'POST',
    pathname: '/api/rtc/join',
    query: {},
    body: {
      roomId: '999-111',
      peerId: 'peer-c',
      displayName: 'Agent Charlie',
      inCall: true,
    },
  });

  // Peer A sends SDP offer specifically to Peer B
  const sigRes = await handleApiRequest({
    method: 'POST',
    pathname: '/api/rtc/signal',
    query: {},
    body: {
      signalId: 'sig-offer-1',
      roomId: '482-910',
      fromPeerId: 'peer-a',
      toPeerId: 'peer-b',
      type: 'offer',
      sdp: { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\n' },
    },
  });
  assert.equal(sigRes.status, 200);

  // Peer B polls room snapshot and receives Peer A's offer
  const snapB = await handleApiRequest({
    method: 'GET',
    pathname: '/api/rtc/room',
    query: { roomId: '482-910', peerId: 'peer-b', since: '0' },
    body: {},
  });
  const snapBData = snapB.data as {
    peers: Array<{ peerId: string }>;
    signals: Array<{ signalId: string; type: string; fromPeerId: string }>;
  };
  assert.equal(snapBData.peers.length, 2);
  assert.equal(snapBData.signals.length, 1);
  assert.equal(snapBData.signals[0].signalId, 'sig-offer-1');
  assert.equal(snapBData.signals[0].fromPeerId, 'peer-a');

  // Peer A leaves; room 482-910 now has only Peer B
  await handleApiRequest({
    method: 'POST',
    pathname: '/api/rtc/leave',
    query: {},
    body: { roomId: '482-910', peerId: 'peer-a' },
  });
  const afterLeave = await handleApiRequest({
    method: 'GET',
    pathname: '/api/rtc/room',
    query: { roomId: '482-910', peerId: 'peer-b', since: '0' },
    body: {},
  });
  const afterData = afterLeave.data as { peers: Array<{ peerId: string }> };
  assert.deepEqual(
    afterData.peers.map((p) => p.peerId),
    ['peer-b']
  );

  resetRtcSignalingForTest();
});

test('24-hour IST timing helpers convert UTC timestamps, hours, and legacy labels accurately', async () => {
  const {
    formatIstClock,
    formatIstShortTime,
    formatIstDate,
    formatIstDateTime,
    formatUtcHourAsIst,
    parseTimestamp,
  } = await import('./time');

  // 18:30:00Z = 00:00:00 IST next calendar day (strictly 24-hour, no AM/PM)
  assert.equal(formatIstClock('2026-12-27T18:30:00Z'), '00:00:00 IST');
  assert.equal(formatIstDate('2026-12-27T18:30:00Z'), '2026-12-28');
  assert.equal(formatIstDateTime('2026-12-27T18:30:00Z'), '2026-12-28 00:00 IST');

  // 13:45:09Z = 19:15:09 IST (24-hour afternoon/evening)
  assert.equal(formatIstClock('2026-12-27T13:45:09Z'), '19:15:09 IST');
  assert.equal(formatIstShortTime('2026-12-27T13:45:09Z'), '19:15 IST');

  // Legacy formatted strings (both UTC and IST) parse and normalize cleanly
  const fromUtc = parseTimestamp('2026-12-24 16:40 UTC');
  const fromIst = parseTimestamp('2026-12-24 22:10 IST');
  assert.ok(fromUtc && fromIst);
  assert.equal(fromUtc.getTime(), fromIst.getTime());
  assert.equal(formatIstDateTime('2026-12-24 16:40 UTC'), '2026-12-24 22:10 IST');

  // UTC hour schedule conversion (e.g., 7 UTC -> 12:30 IST, 20 UTC -> 01:30 IST)
  assert.equal(formatUtcHourAsIst(7), '12:30 IST');
  assert.equal(formatUtcHourAsIst(20), '01:30 IST');

  // Freshness scoring understands IST-formatted timestamps
  const { assessSourceFreshness } = await import('./analytics');
  const recentIst = formatIstDateTime(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000));
  const freshness = assessSourceFreshness(recentIst);
  assert.equal(freshness.label, 'Fresh');
});

test('upgraded telemetry filters support geo-proximity airspace matching, route sorting, and brief formatting', async () => {
  const {
    buildTelemetryBriefText,
    DEFAULT_ASSET_VISIBILITY,
    matchesAssetFilters,
    sortTelemetryAssets,
  } = await import('./telemetry');
  const { handleApiRequest } = await import('../../server/apiRoutes');

  const delhiOverflight = {
    id: 'flt-800123',
    callsign: 'AIC112',
    type: 'Airborne' as const,
    lat: 28.61,
    lng: 77.21,
    heading: 120,
    speedKnots: 465,
    altitudeMeters: 10800,
    military: false,
    verifiedLive: true,
    originCountry: 'South Asia',
    mission: 'ADS-B live transponder',
    lastPingIso: '2026-12-27T13:45:00Z',
  };

  const tokyoMil = {
    id: 'flt-ae9999',
    callsign: 'REACH01',
    type: 'Airborne' as const,
    lat: 35.62,
    lng: 139.78,
    heading: 90,
    speedKnots: 410,
    altitudeMeters: 9500,
    military: true,
    verifiedLive: true,
    originCountry: 'United States',
    origin: 'RJTT',
    destination: 'KLAX',
    mission: 'Military transport',
  };

  // Country search "India" matches flights in Indian airspace via hub geo-proximity even if originCountry says "South Asia"
  assert.equal(
    matchesAssetFilters(delhiOverflight, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: 'India',
      departure: '',
      landing: '',
    }),
    true
  );
  assert.equal(
    matchesAssetFilters(tokyoMil, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: 'India',
      departure: '',
      landing: '',
    }),
    false
  );

  // Explicit route matching vs unfiled hub proximity
  assert.equal(
    matchesAssetFilters(tokyoMil, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: '',
      departure: 'RJTT',
      landing: 'LAX',
    }),
    true
  );
  assert.equal(
    matchesAssetFilters(delhiOverflight, DEFAULT_ASSET_VISIBILITY, {
      query: '',
      country: '',
      departure: 'VIDP',
      landing: '',
    }),
    true
  );

  // Sorting: military first, distance from Delhi, speed
  const sortedMil = sortTelemetryAssets([delhiOverflight, tokyoMil], 'military');
  assert.equal(sortedMil[0].id, tokyoMil.id);

  const sortedDist = sortTelemetryAssets([tokyoMil, delhiOverflight], 'distance', { lat: 28.55, lng: 77.1 });
  assert.equal(sortedDist[0].id, delhiOverflight.id);

  // 24-hour IST brief text
  const brief = buildTelemetryBriefText(delhiOverflight);
  assert.ok(brief.includes('AIC112'));
  assert.ok(brief.includes('19:15 IST'));

  // Batch route enrichment endpoint returns valid 200 payload on empty batch
  const enrichRes = await handleApiRequest({
    method: 'POST',
    pathname: '/api/live/enrich-routes',
    query: {},
    body: { items: [] },
  });
  assert.equal(enrichRes.status, 200);
});

test('global rail catalog, flight domestic/international classification, TRN domain, and rail-network API work cleanly', async () => {
  const {
    buildTelemetryBriefText,
    classifyFlightScope,
    DEFAULT_ASSET_VISIBILITY,
    getAssetDomainKey,
    matchesAssetFilters,
  } = await import('./telemetry');
  const { GLOBAL_RAIL_CORRIDORS, interpolateCorridorPosition } = await import('../data/globalRailCatalog');
  const { handleApiRequest } = await import('../../server/apiRoutes');

  // Domestic vs International flight classification by ICAO route
  assert.equal(classifyFlightScope({ origin: 'VIDP', destination: 'VABB' }), 'domestic');
  assert.equal(classifyFlightScope({ origin: 'VIDP', destination: 'OMDB' }), 'international');
  assert.equal(classifyFlightScope({ origin: 'KJFK', destination: 'KLAX' }), 'domestic');
  assert.equal(classifyFlightScope({ origin: 'EGLL', destination: 'LFPG' }), 'international');
  assert.equal(classifyFlightScope({ callsign: 'IGO123' }), 'domestic');
  assert.equal(classifyFlightScope({ callsign: 'UAE204' }), 'international');

  // Rail catalog integrity & interpolation
  assert.ok(GLOBAL_RAIL_CORRIDORS.length >= 20, 'Catalog should cover domestic and international global corridors');
  const domesticCorridors = GLOBAL_RAIL_CORRIDORS.filter((c) => c.scope === 'domestic');
  const intlCorridors = GLOBAL_RAIL_CORRIDORS.filter((c) => c.scope === 'international');
  assert.ok(domesticCorridors.length > 0 && intlCorridors.length > 0);

  const sampleCorridor = GLOBAL_RAIL_CORRIDORS[0];
  const interp = interpolateCorridorPosition(sampleCorridor, 1766900000);
  assert.ok(Number.isFinite(interp.lat) && Number.isFinite(interp.lng));
  assert.ok(interp.heading >= 0 && interp.heading < 360);
  assert.ok(interp.fromStation.length > 0 && interp.toStation.length > 0);
  assert.ok(interp.progress >= 0 && interp.progress <= 1);

  // TRN domain key & scope filtering
  const localTrain = {
    id: 'trn-ind-vande',
    callsign: 'VB-22436',
    type: 'Train' as const,
    lat: 27.18,
    lng: 78.02,
    heading: 135,
    speedKnots: 86,
    altitudeMeters: 170,
    military: false,
    verifiedLive: false,
    scope: 'domestic' as const,
    originCountry: 'India',
    organization: 'Indian Railways',
    origin: 'New Delhi',
    destination: 'Varanasi',
    mission: 'High-Speed domestic rail corridor',
  };
  const intlTrain = {
    id: 'trn-eur-eurostar',
    callsign: 'ES-9014',
    type: 'Train' as const,
    lat: 50.95,
    lng: 1.85,
    heading: 120,
    speedKnots: 162,
    altitudeMeters: 30,
    military: false,
    verifiedLive: false,
    scope: 'international' as const,
    originCountry: 'United Kingdom / France',
    organization: 'Eurostar',
    origin: 'London St Pancras',
    destination: 'Paris Gare du Nord',
    mission: 'International cross-border express',
  };

  assert.equal(getAssetDomainKey(localTrain), 'TRN');
  assert.equal(
    matchesAssetFilters(localTrain, DEFAULT_ASSET_VISIBILITY, { query: '', country: '', departure: '', landing: '' }, 'ALL', 'DOMESTIC'),
    true
  );
  assert.equal(
    matchesAssetFilters(localTrain, DEFAULT_ASSET_VISIBILITY, { query: '', country: '', departure: '', landing: '' }, 'ALL', 'INTERNATIONAL'),
    false
  );
  assert.equal(
    matchesAssetFilters(intlTrain, DEFAULT_ASSET_VISIBILITY, { query: '', country: '', departure: '', landing: '' }, 'ALL', 'INTERNATIONAL'),
    true
  );
  assert.equal(
    matchesAssetFilters(intlTrain, { ...DEFAULT_ASSET_VISIBILITY, TRN: false }, { query: '', country: '', departure: '', landing: '' }),
    false
  );

  // Brief text uses km/h for trains and includes Scope
  const trainBrief = buildTelemetryBriefText(localTrain);
  assert.ok(trainBrief.includes('km/h'), 'Train brief should display speed in km/h');
  assert.ok(trainBrief.includes('Local / Domestic'));

  // /api/live/rail-network endpoint filters cleanly
  const railAll = await handleApiRequest({
    method: 'GET',
    pathname: '/api/live/rail-network',
    query: {},
    body: {},
  });
  assert.equal(railAll.status, 200);
  const railData = railAll.data as { total: number; domesticCount: number; internationalCount: number; corridors: unknown[] };
  assert.ok(railData.total >= 20 && railData.domesticCount > 0 && railData.internationalCount > 0);

  const railIndiaIntl = await handleApiRequest({
    method: 'GET',
    pathname: '/api/live/rail-network',
    query: { country: 'India', scope: 'domestic' },
    body: {},
  });
  assert.equal(railIndiaIntl.status, 200);
  assert.ok((railIndiaIntl.data as { total: number }).total > 0);
});

