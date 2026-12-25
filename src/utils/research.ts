import type {
  EvidenceClass,
  FrameworkCriterion,
  MapOverlay,
  MapPin,
  MapPinCategory,
  ResearchItem,
} from '../types/intel';
import { EVIDENCE_CLASSES } from '../types/intel';

export interface GeoJsonFeature {
  type: 'Feature';
  properties: Record<string, string | number | undefined>;
  geometry:
    | { type: 'Point'; coordinates: [number, number] }
    | { type: 'LineString'; coordinates: Array<[number, number]> };
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  name?: string;
  features: GeoJsonFeature[];
}

export function pinsAndOverlaysToGeoJson(
  pins: MapPin[],
  overlays: MapOverlay[],
  collectionName = 'Meridian Desk Map Collection'
): GeoJsonFeatureCollection {
  const features: GeoJsonFeature[] = [];

  for (const pin of pins) {
    features.push({
      type: 'Feature',
      properties: {
        kind: 'pin',
        id: pin.id,
        title: pin.title,
        category: pin.category,
        confidence: pin.confidence,
        notes: pin.notes,
        capturedAt: pin.capturedAt,
        caseId: pin.caseId,
      },
      geometry: {
        type: 'Point',
        coordinates: [pin.lng, pin.lat],
      },
    });
  }

  for (const ov of overlays) {
    if (ov.type === 'circle' && ov.points[0]) {
      features.push({
        type: 'Feature',
        properties: {
          kind: 'aoi_circle',
          id: ov.id,
          title: ov.title,
          radiusMeters: ov.radiusMeters ?? 2500,
          notes: ov.notes,
          color: ov.color,
          caseId: ov.caseId,
        },
        geometry: {
          type: 'Point',
          coordinates: [ov.points[0].lng, ov.points[0].lat],
        },
      });
    } else if (ov.type === 'corridor' && ov.points.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {
          kind: 'corridor',
          id: ov.id,
          title: ov.title,
          notes: ov.notes,
          color: ov.color,
          caseId: ov.caseId,
        },
        geometry: {
          type: 'LineString',
          coordinates: ov.points.map((pt) => [pt.lng, pt.lat]),
        },
      });
    }
  }

  return {
    type: 'FeatureCollection',
    name: collectionName,
    features,
  };
}

const VALID_PIN_CATEGORIES: MapPinCategory[] = [
  'Infrastructure',
  'Maritime',
  'Aviation',
  'Facility',
  'Observation',
  'Meeting Point',
  'Energy',
  'Diplomatic',
  'Environment',
  'Trade Route',
];

export function parseGeoJsonToPins(
  rawJson: string,
  defaultCaseId: string
): { pins: Array<Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>>; error?: string } {
  try {
    const parsed = JSON.parse(rawJson) as Partial<GeoJsonFeatureCollection>;
    if (!parsed || parsed.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) {
      return { pins: [], error: 'Invalid GeoJSON: expected a FeatureCollection object.' };
    }

    const pins: Array<Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>> = [];

    for (const feat of parsed.features) {
      if (feat?.geometry?.type !== 'Point') continue;
      if (feat.properties?.kind === 'aoi_circle') continue;
      const coords = feat.geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        continue;
      }

      const rawCat = String(feat.properties?.category ?? 'Observation') as MapPinCategory;
      const category = VALID_PIN_CATEGORIES.includes(rawCat) ? rawCat : 'Observation';
      const rawConf = String(feat.properties?.confidence ?? 'Probable');
      const confidence: MapPin['confidence'] =
        rawConf === 'Verified' || rawConf === 'Unverified' ? rawConf : 'Probable';

      pins.push({
        caseId: defaultCaseId,
        title: String(feat.properties?.title || feat.properties?.name || `Imported Point ${pins.length + 1}`).slice(0, 120),
        category,
        lat,
        lng,
        notes: String(feat.properties?.notes || feat.properties?.description || 'Imported via GeoJSON.').slice(0, 500),
        confidence,
      });
    }

    if (pins.length === 0) {
      return { pins: [], error: 'No valid Point features found in this GeoJSON file.' };
    }

    return { pins };
  } catch {
    return { pins: [], error: 'Could not parse JSON. Verify the GeoJSON syntax.' };
  }
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}

export function researchItemsToBibtex(items: ResearchItem[]): string {
  return items
    .map((item, idx) => {
      const safeKey = item.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 24);
      const year = /^\d{4}$/.test(item.citationYear) ? item.citationYear : '2026';
      const author = (item.citationAuthor || 'Meridian Desk Analyst').replace(/[{}]/g, '');
      const title = item.title.replace(/[{}]/g, '');
      const note = `Evidence classification: ${item.evidenceClass}. ${item.projectTag}`.replace(/[{}]/g, '');
      const urlLine = item.sourceUrl ? `  url = {${item.sourceUrl}},\n` : '';
      return `@misc{${safeKey || 'ref'}_${year}_${idx + 1},\n  author = {${author}},\n  title = {${title}},\n  year = {${year}},\n${urlLine}  note = {${note}}\n}`;
    })
    .join('\n\n');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildWordDocumentHtml(title: string, sections: Array<{ heading: string; body: string }>): string {
  const sectionHtml = sections
    .map(
      (sec) =>
        `<h2>${escapeHtml(sec.heading)}</h2>\n<p>${escapeHtml(sec.body).replace(/\n/g, '<br/>')}</p>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 780px; margin: 24px auto; }
  h1 { font-size: 22pt; color: #0f4c5c; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
  h2 { font-size: 13pt; color: #0f172a; margin-top: 18px; margin-bottom: 6px; }
  p { font-size: 10.5pt; margin: 0 0 10px 0; }
  .meta { font-size: 9pt; color: #475569; margin-bottom: 18px; }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Generated by Meridian Desk Intelligence Workbench · ${escapeHtml(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC</p>
${sectionHtml}
</body>
</html>`;
}

export function countByEvidenceClass(
  items: Array<{ evidenceClass: EvidenceClass }>
): Record<EvidenceClass, number> {
  const counts = Object.fromEntries(
    EVIDENCE_CLASSES.map((cls) => [cls, 0])
  ) as Record<EvidenceClass, number>;

  for (const item of items) {
    if (item.evidenceClass in counts) {
      counts[item.evidenceClass] += 1;
    }
  }
  return counts;
}

export function computeWeightedScore(
  criteria: FrameworkCriterion[],
  scores: Record<string, number>
): number {
  const totalWeight = criteria.reduce((sum, c) => sum + Math.max(0, c.weight), 0);
  if (totalWeight === 0) return 0;
  const weightedSum = criteria.reduce((sum, c) => {
    const val = Math.min(5, Math.max(0, Number(scores[c.id] ?? 0)));
    return sum + val * Math.max(0, c.weight);
  }, 0);
  return Math.round((weightedSum / (totalWeight * 5)) * 100);
}
