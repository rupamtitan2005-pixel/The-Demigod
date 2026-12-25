import type {
  HumintSource,
  InfoCredibility,
  IntelCase,
  MapPin,
  NewsDispatch,
  SourceReliability,
} from '../types/intel';

export const RELIABILITY_SCALE: Record<SourceReliability, { label: string; description: string }> = {
  A: { label: 'Completely Reliable', description: 'No doubt of authenticity, trustworthiness, or competency; history of complete reliability.' },
  B: { label: 'Usually Reliable', description: 'Minor doubt; history of mostly valid information.' },
  C: { label: 'Fairly Reliable', description: 'Doubt; has provided valid information in the past.' },
  D: { label: 'Not Usually Reliable', description: 'Significant doubt; limited history of valid reporting.' },
  E: { label: 'Unreliable', description: 'Lacks authenticity or trustworthiness; history of invalid reporting.' },
  F: { label: 'Cannot Be Judged', description: 'No basis exists for evaluating the reliability of the source.' },
};

export const CREDIBILITY_SCALE: Record<InfoCredibility, { label: string; description: string }> = {
  '1': { label: 'Confirmed', description: 'Confirmed by other independent sources; logical and consistent.' },
  '2': { label: 'Probably True', description: 'Not yet confirmed, but logical and consistent with other data.' },
  '3': { label: 'Possibly True', description: 'Reasonably logical and agrees with some known information.' },
  '4': { label: 'Doubtful', description: 'Not logical or contradicted by other reporting.' },
  '5': { label: 'Improbable', description: 'Not logical; contradicted by established information.' },
  '6': { label: 'Cannot Be Judged', description: 'No basis exists to evaluate the validity of the information.' },
};

export function getAdmiraltyCode(reliability: SourceReliability, credibility: InfoCredibility): string {
  return `${reliability}${credibility}`;
}

export function getAdmiraltyTone(
  reliability: SourceReliability,
  credibility: InfoCredibility
): 'strong' | 'moderate' | 'caution' | 'unknown' {
  if (reliability === 'F' || credibility === '6') return 'unknown';
  if ((reliability === 'A' || reliability === 'B') && (credibility === '1' || credibility === '2')) {
    return 'strong';
  }
  if (reliability === 'E' || credibility === '4' || credibility === '5') {
    return 'caution';
  }
  return 'moderate';
}

export function formatCaseMarkdown(
  intelCase: IntelCase,
  pins: MapPin[],
  sources: HumintSource[],
  dispatches: NewsDispatch[]
): string {
  const lines: string[] = [
    `# ${intelCase.code}: ${intelCase.title}`,
    '',
    `- **Region**: ${intelCase.region}`,
    `- **Status**: ${intelCase.status}`,
    `- **Priority**: ${intelCase.priority}`,
    `- **Last Updated**: ${intelCase.updatedAt}`,
    '',
    '## Executive Summary',
    intelCase.summary,
    '',
    '## Case Notes & Evidence Log',
  ];

  if (intelCase.notes.length === 0) {
    lines.push('_No notes recorded._');
  } else {
    intelCase.notes.forEach((n) => {
      lines.push(`- **${n.category}** (${n.timestamp}): ${n.text}`);
    });
  }

  lines.push('', '## Map Collection Pins');
  if (pins.length === 0) {
    lines.push('_No map pins linked to this case._');
  } else {
    pins.forEach((p) => {
      lines.push(
        `- **${p.title}** [${p.category} · ${p.confidence}] — \`${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}\` — ${p.notes}`
      );
    });
  }

  lines.push('', '## HUMINT Source Assessments');
  if (sources.length === 0) {
    lines.push('_No HUMINT sources logged._');
  } else {
    sources.forEach((s) => {
      lines.push(
        `- **${s.codename}** (Admiralty \`${s.reliability}${s.credibility}\` · ${s.corroborationStatus}): ${s.debriefSummary}`
      );
    });
  }

  lines.push('', '## Grounded OSINT News Dispatches');
  if (dispatches.length === 0) {
    lines.push('_No saved news dispatches linked._');
  } else {
    dispatches.forEach((d) => {
      lines.push(`### ${d.query} (${d.generatedAt.slice(0, 10)})`);
      lines.push(d.summary);
      if (d.sources.length > 0) {
        lines.push('', 'Sources:');
        d.sources.forEach((src) => lines.push(`- [${src.title}](${src.url})`));
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}
