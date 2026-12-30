import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChronologicalTimeline,
  canonicalizeOsintUrl,
  compareOsintRecords,
  computeContentFingerprint,
  detectDuplicateOsintRecord,
  extractPlainTextFromHtml,
  filterOsintRecords,
  isPathAllowedByRobots,
  parseRobotsTxt,
  parseRssOrAtomFeed,
  validatePublicHttpUrl,
} from './publicOsint';
import { harvestWorkspaceEvidence, normalizePublicOsintToEvidence } from './analysisEngine';
import { handleApiRequest } from '../../server/apiRoutes';
import type { PublicOsintRecord } from '../types/intel';
import { INITIAL_WORKSPACE_STATE } from '../data/seedData';

function makeRecord(overrides: Partial<PublicOsintRecord> = {}): PublicOsintRecord {
  const originalText =
    overrides.originalText ||
    'Port of Rotterdam published official cold-chain anchorage scheduling updates for Maasvlakte II terminals.';
  return {
    id: 'osint-test-1',
    title: 'Maasvlakte II Cold-Chain Advisory',
    sourceUrl: 'https://www.portofrotterdam.com/en/news/maasvlakte-advisory?utm_source=rss',
    canonicalUrl: canonicalizeOsintUrl(
      overrides.sourceUrl || 'https://www.portofrotterdam.com/en/news/maasvlakte-advisory?utm_source=rss'
    ),
    sourceName: 'Port of Rotterdam Authority',
    sourceType: 'Government Website',
    sourceLayer: 'Primary Source',
    countryId: 'ctry-netherlands',
    countryLabel: 'Netherlands',
    subjectTags: ['Port', 'Maritime', 'Cold Chain'],
    publishedAt: '2026-12-23',
    collectedAt: '2026-12-24 10:15 IST',
    originalText,
    language: 'en',
    processingStatus: 'Verified',
    robotsStatus: 'Permitted',
    complianceNote: 'robots.txt permitted public notice collection.',
    contentHash: computeContentFingerprint(originalText),
    extractedEntities: [
      { id: 'ent-t1', name: 'Port of Rotterdam Authority', type: 'Organization', role: 'Port regulator' },
      { id: 'ent-t2', name: 'Maasvlakte II', type: 'Location', role: 'Terminal complex' },
    ],
    extractedEvents: [
      {
        id: 'ev-1',
        date: '2026-12-23',
        title: 'Cold-chain berth slot notice issued',
        category: 'Infrastructure',
        description: 'Official advisory on reefer gate scheduling.',
      },
    ],
    analystInterpretation: 'Indicates administrative reefer gate prioritization rather than berth outage.',
    reliability: 'A',
    credibility: '1',
    confidence: 'High',
    ...overrides,
  };
}

test('validatePublicHttpUrl blocks SSRF private/loopback/internal hosts and credentials', () => {
  assert.equal(validatePublicHttpUrl('https://localhost/test').ok, false);
  assert.equal(validatePublicHttpUrl('http://127.0.0.1:8080/admin').ok, false);
  assert.equal(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validatePublicHttpUrl('http://10.0.1.5/internal').ok, false);
  assert.equal(validatePublicHttpUrl('http://192.168.1.10/router').ok, false);
  assert.equal(validatePublicHttpUrl('http://172.16.4.2/db').ok, false);
  assert.equal(validatePublicHttpUrl('http://[::1]/secret').ok, false);
  assert.equal(validatePublicHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validatePublicHttpUrl('https://user:pass@example.com/private').ok, false);

  const valid = validatePublicHttpUrl('https://www.federalregister.gov/api/v1/documents.json');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.hostname, 'www.federalregister.gov');
  }
});

test('parseRobotsTxt and isPathAllowedByRobots enforce longest-match Allow vs Disallow rules', () => {
  const robots = `
User-agent: *
Disallow: /private/
Disallow: /reports/
Allow: /reports/public/

User-agent: MeridianDesk
Disallow: /restricted-bot/
Allow: /reports/public/brief.html
`;
  const rules = parseRobotsTxt(robots, 'MeridianDesk');
  assert.equal(rules.matchedAgent, 'MeridianDesk');
  assert.equal(isPathAllowedByRobots(rules, '/restricted-bot/data').allowed, false);
  assert.equal(isPathAllowedByRobots(rules, '/reports/public/brief.html').allowed, true);

  const wildcardRules = parseRobotsTxt(
    `
User-agent: *
Disallow: /admin/
Allow: /admin/public-bulletin
`,
    'MeridianDesk'
  );
  assert.equal(isPathAllowedByRobots(wildcardRules, '/admin/users').allowed, false);
  assert.equal(isPathAllowedByRobots(wildcardRules, '/admin/public-bulletin').allowed, true);
});

test('canonicalizeOsintUrl & detectDuplicateOsintRecord catch UTM variants, identical hashes, and fuzzy text overlaps', () => {
  const base = makeRecord();
  const c1 = canonicalizeOsintUrl('https://Example.ORG/path/doc/?utm_source=x&id=9&fbclid=abc');
  const c2 = canonicalizeOsintUrl('https://example.org/path/doc?id=9');
  assert.equal(c1, c2);

  // 1. Canonical URL match ignoring tracking parameters
  const urlDup = detectDuplicateOsintRecord(
    {
      sourceUrl: 'https://www.portofrotterdam.com/en/news/maasvlakte-advisory?fbclid=123',
      title: 'Different mirror title',
      originalText: 'Short mirror summary.',
    },
    [base]
  );
  assert.equal(urlDup.isDuplicate, true);
  assert.equal(urlDup.matchId, base.id);

  // 2. Identical content hash under different URL
  const hashDup = detectDuplicateOsintRecord(
    {
      sourceUrl: 'https://mirror.example.org/copy',
      title: 'Completely Different Copy Headline',
      originalText: base.originalText,
    },
    [base]
  );
  assert.equal(hashDup.isDuplicate, true);

  // 3. Unrelated text stays distinct
  const unique = detectDuplicateOsintRecord(
    {
      sourceUrl: 'https://www.mas.gov.sg/news/trade-guidance-2026',
      title: 'MAS Monetary Policy & Cross-Border Trade Guidance',
      originalText:
        'Monetary Authority of Singapore issued quarterly liquidity operations and foreign exchange reserve disclosures.',
    },
    [base]
  );
  assert.equal(unique.isDuplicate, false);
});

test('parseRssOrAtomFeed and extractPlainTextFromHtml parse feeds, metadata, and respect noindex/paywalls', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0"><channel><title>Official Gazette</title>
    <item>
      <title>Maritime Corridor Directive 14</title>
      <link>/directives/14</link>
      <pubDate>Tue, 22 Dec 2026 09:00:00 GMT</pubDate>
      <dc:creator>Maritime Directorate</dc:creator>
      <description><![CDATA[<p>Issued revised winter pilotage rules.</p>]]></description>
    </item>
  </channel></rss>`;
  const parsedRss = parseRssOrAtomFeed(rss, 'https://official.example.org/feed.xml');
  assert.equal(parsedRss.feedType, 'rss');
  assert.equal(parsedRss.items.length, 1);
  assert.equal(parsedRss.items[0].url, 'https://official.example.org/directives/14');
  assert.equal(parsedRss.items[0].publishedAt, '2026-12-22');

  const htmlDoc = `<!doctype html><html lang="en"><head>
    <title>Customs Bulletin | Official Site</title>
    <meta property="og:title" content="Customs Cold-Chain Inspection Bulletin" />
    <meta name="author" content="Netherlands Customs" />
    <meta property="article:published_time" content="2026-12-24T08:30:00Z" />
    <script>alert("xss")</script>
  </head><body><article><p>Inspection lane hours expanded for medical and perishable freight.</p><p>Second official paragraph confirming gate 4 clearance metrics.</p></article></body></html>`;
  const doc = extractPlainTextFromHtml(htmlDoc);
  assert.equal(doc.noindexRestricted, false);
  assert.equal(doc.paywallSuspected, false);
  assert.equal(doc.title, 'Customs Cold-Chain Inspection Bulletin');
  assert.equal(doc.author, 'Netherlands Customs');
  assert.equal(doc.publishedAt, '2026-12-24');
  assert.ok(!doc.originalText.includes('alert("xss")'));

  const noindexHtml = `<html><head><meta name="robots" content="noindex, noarchive" /></head><body><p>Private notice</p></body></html>`;
  assert.equal(extractPlainTextFromHtml(noindexHtml).noindexRestricted, true);
});

test('filterOsintRecords, buildChronologicalTimeline, compareOsintRecords, and Evidence Engine harvest integration', () => {
  const primary = makeRecord({ id: 'rec-1', publishedAt: '2026-12-23' });
  const secondary = makeRecord({
    id: 'rec-2',
    title: 'Shipping Gazette Reports Longer Reefer Turnaround',
    sourceName: 'European Maritime Wire',
    sourceType: 'Public News Feed',
    sourceLayer: 'Secondary Reporting',
    publishedAt: '2026-12-25',
    confidence: 'Moderate',
    processingStatus: 'Extracted',
    extractedEntities: [
      { id: 'ent-t3', name: 'Port of Rotterdam Authority', type: 'Organization', role: 'Cited authority' },
      { id: 'ent-t4', name: 'Maasvlakte II', type: 'Location', role: 'Terminal area' },
    ],
    extractedEvents: [
      {
        id: 'ev-2',
        date: '2026-12-25',
        title: 'Feeder vessels delayed 24h at outer buoys',
        category: 'Infrastructure',
        description: 'Trade wire reported reefer dwell expansion.',
      },
    ],
  });

  const filtered = filterOsintRecords([primary, secondary], {
    country: 'Netherlands',
    subjectQuery: 'reefer',
    dateFrom: '2026-12-24',
    dateTo: '',
    sourceType: 'All',
    sourceLayer: 'Secondary Reporting',
    confidence: 'Moderate',
    processingStatus: 'All',
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'rec-2');

  const timeline = buildChronologicalTimeline([primary, secondary], 'asc');
  assert.equal(timeline.length, 2);
  assert.equal(timeline[0].date, '2026-12-23');
  assert.equal(timeline[1].date, '2026-12-25');

  const cmp = compareOsintRecords([primary, secondary]);
  assert.equal(cmp.primaryCount, 1);
  assert.equal(cmp.secondaryCount, 1);
  assert.equal(cmp.uniqueSources, 2);
  assert.ok(cmp.sharedEntities.some((e) => e.name === 'Port of Rotterdam Authority'));

  const normalized = normalizePublicOsintToEvidence(primary);
  assert.equal(normalized.originModule, 'OSINT Public Source');
  assert.equal(normalized.classification, 'Verified fact');

  const harvested = harvestWorkspaceEvidence(
    { ...INITIAL_WORKSPACE_STATE, osintRecords: [primary] },
    { countryId: 'ctry-netherlands' }
  );
  assert.ok(harvested.some((e) => e.originModule === 'OSINT Public Source' && e.sourceOriginId === primary.id));
});

test('API routes /api/osint/* reject invalid/private targets and empty inputs gracefully without fabrication', async () => {
  const ssrfRes = await handleApiRequest({
    method: 'POST',
    pathname: '/api/osint/fetch',
    query: {},
    body: { url: 'http://127.0.0.1:3000/api/health' },
  });
  assert.equal(ssrfRes.status, 400);
  assert.equal((ssrfRes.data as { processingStatus?: string }).processingStatus, 'Policy Blocked');

  const badDiscover = await handleApiRequest({
    method: 'POST',
    pathname: '/api/osint/discover',
    query: {},
    body: { query: 'a', providerId: 'all' },
  });
  assert.equal(badDiscover.status, 400);

  const badExtract = await handleApiRequest({
    method: 'POST',
    pathname: '/api/osint/extract',
    query: {},
    body: { title: 'Short', originalText: 'Too short' },
  });
  assert.equal(badExtract.status, 400);

  const badTranslate = await handleApiRequest({
    method: 'POST',
    pathname: '/api/osint/translate',
    query: {},
    body: { originalText: 'hi', targetLanguage: 'English' },
  });
  assert.equal(badTranslate.status, 400);

  const badCompare = await handleApiRequest({
    method: 'POST',
    pathname: '/api/osint/compare',
    query: {},
    body: { records: [{ id: 'only-one' }] },
  });
  assert.equal(badCompare.status, 400);
});
