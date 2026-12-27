import { GoogleGenAI } from '@google/genai/web';
import { computeOrbitalTrack, type TleRecord } from '../src/utils/orbital';
import {
  getAlertProviderConfig,
  getAlertStatus,
  sendDailyIntelAlerts,
  type AlertDispatchPayload,
} from './dailyIntelCron';
import {
  getRoomSnapshot,
  relayRoomSignal,
  removeRoomPeer,
  upsertRoomPeer,
  type RtcSignalRecord,
} from './rtcSignaling';

export const PERMISSIONS_POLICY_HEADER =
  'camera=(self), microphone=(self), geolocation=(self), display-capture=(self), autoplay=(self), clipboard-write=(self)';

export interface ApiRequestInput {
  method: string;
  pathname: string;
  query: Record<string, string>;
  body: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  apiKey?: string;
}

export interface ApiResponseOutput {
  status: number;
  data: unknown;
}

interface LiveArticle {
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  description: string;
}

let cachedAudioKey = '';
let cachedAudioClient: GoogleGenAI | null = null;

function resolveApiKey(rawKey?: string): string | null {
  const key = (rawKey || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return key;
}

function getGeminiClient(rawKey?: string): GoogleGenAI | null {
  const apiKey = resolveApiKey(rawKey);
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
function getAudioGeminiClient(rawKey?: string): GoogleGenAI | null {
  const apiKey = resolveApiKey(rawKey);
  if (!apiKey) return null;
  if (!cachedAudioClient || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission denied or invalid. Check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached for the Gemini API. Please retry shortly.',
    };
  }
  return {
    status: 500,
    message: raw || 'Unable to complete intelligence request.',
  };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, num: string) => {
      const code = Number.parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? decodeXmlEntities(match[1]) : '';
}

function sanitizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.includes('/apiclick.aspx')) {
      const inner = parsed.searchParams.get('url');
      if (inner) {
        const innerParsed = new URL(inner);
        if (innerParsed.protocol === 'http:' || innerParsed.protocol === 'https:') {
          return innerParsed.toString();
        }
      }
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function parseRssFeed(xml: string, fallbackSource: string): LiveArticle[] {
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const results: LiveArticle[] = [];
  for (const item of items) {
    const rawTitle = extractTag(item, 'title');
    const rawLink = extractTag(item, 'link');
    const url = sanitizeHttpUrl(rawLink);
    if (!rawTitle || !url) continue;

    let title = rawTitle;
    let source = extractTag(item, 'News:Source') || extractTag(item, 'source') || fallbackSource;
    if (source !== fallbackSource && rawTitle.endsWith(` - ${source}`)) {
      title = rawTitle.slice(0, -(source.length + 3)).trim();
    } else if (source === fallbackSource && rawTitle.includes(' - ')) {
      const lastDash = rawTitle.lastIndexOf(' - ');
      if (lastDash > 10 && rawTitle.length - lastDash < 60) {
        title = rawTitle.slice(0, lastDash).trim();
        source = rawTitle.slice(lastDash + 3).trim();
      }
    }

    const pubDateRaw = extractTag(item, 'pubDate');
    const description = extractTag(item, 'description').slice(0, 320);

    results.push({
      title,
      url,
      source: source || fallbackSource,
      publishedAt: pubDateRaw,
      description,
    });
  }
  return results;
}

async function fetchLiveNewsArticles(searchQuery: string): Promise<LiveArticle[]> {
  const encoded = encodeURIComponent(searchQuery);
  const urls = [
    {
      label: 'Google News',
      url: `https://news.google.com/rss/search?q=${encoded}&hl=en-US&gl=US&ceid=US:en`,
    },
    {
      label: 'Bing News',
      url: `https://www.bing.com/news/search?q=${encoded}&format=rss&mkt=en-US&setlang=en`,
    },
  ];

  const settled = await Promise.allSettled(
    urls.map(async (feed) => {
      const resp = await fetch(feed.url, {
        signal: AbortSignal.timeout(7000),
        headers: { 'User-Agent': 'Mozilla/5.0 MeridianDesk/1.0' },
      });
      if (!resp.ok) return [] as LiveArticle[];
      const xml = await resp.text();
      return parseRssFeed(xml, feed.label);
    })
  );

  const combined: LiveArticle[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') {
      combined.push(...s.value);
    }
  }

  const seen = new Set<string>();
  const deduped: LiveArticle[] = [];
  for (const art of combined) {
    const key = art.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 72);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(art);
  }

  deduped.sort((a, b) => {
    const ta = Date.parse(a.publishedAt) || 0;
    const tb = Date.parse(b.publishedAt) || 0;
    return tb - ta;
  });

  return deduped.slice(0, 12);
}

async function runStructuredAi<T extends Record<string, unknown> = Record<string, unknown>>(
  apiKey: string | undefined,
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const ai = getGeminiClient(apiKey);
  if (!ai) {
    return {
      ok: false,
      status: 503,
      error: 'AI analysis requires a configured GEMINI_API_KEY in Settings > Secrets.',
    };
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
    });
    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as T;
    return { ok: true, data: parsed };
  } catch (err) {
    const mapped = extractGeminiError(err);
    return { ok: false, status: mapped.status, error: mapped.message };
  }
}

export async function handleApiRequest(input: ApiRequestInput): Promise<ApiResponseOutput> {
  const method = input.method.toUpperCase();
  const pathname = input.pathname.replace(/\/+$/, '') || '/';
  const body = input.body ?? {};
  const query = input.query ?? {};
  const apiKey = input.apiKey;

  if (method === 'GET' && pathname === '/api/health') {
    return {
      status: 200,
      data: { ok: true, geminiConfigured: Boolean(resolveApiKey(apiKey)) },
    };
  }

  // Live OSINT News & Briefing Sweep backed by real live news RSS feeds + fast Gemini synthesis
  if (method === 'POST' && pathname === '/api/intel/news') {
    const q = typeof body.query === 'string' ? body.query.trim() : '';
    const region = typeof body.region === 'string' ? body.region.trim() : '';
    const focus = typeof body.focus === 'string' ? body.focus.trim() : 'general';

    if (!q || q.length < 3) {
      return {
        status: 400,
        data: { error: 'Please enter a topic or search query of at least 3 characters.' },
      };
    }
    if (q.length > 300) {
      return { status: 400, data: { error: 'Query must be under 300 characters.' } };
    }

    try {
      const combinedQuery = [q, region && region.toLowerCase() !== 'global' ? region : '']
        .filter(Boolean)
        .join(' ')
        .trim();

      let articles = await fetchLiveNewsArticles(combinedQuery);
      if (articles.length === 0 && combinedQuery !== q) {
        articles = await fetchLiveNewsArticles(q);
      }

      if (articles.length === 0) {
        return {
          status: 404,
          data: {
            error: 'No live news articles were found for this query. Try broader keywords.',
          },
        };
      }

      const sources = articles.map((a) => ({
        url: a.url,
        title: a.source ? `${a.title} (${a.source})` : a.title,
      }));

      const digestLines = articles.map((a, i) => {
        const dateLabel = a.publishedAt
          ? (() => {
              const d = new Date(a.publishedAt);
              return Number.isNaN(d.getTime())
                ? a.publishedAt
                : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
            })()
          : 'Recent';
        const descPart = a.description && !a.description.includes(a.title) ? ` — ${a.description}` : '';
        return `${i + 1}. [${dateLabel}] ${a.title} (${a.source})${descPart}`;
      });

      const ai = getGeminiClient(apiKey);
      let summary = '';
      let notice: string | undefined;

      if (ai) {
        try {
          const synthesisPrompt = [
            `Topic: "${q}"`,
            region ? `Geographic focus: ${region}` : '',
            focus && focus !== 'general' ? `Analytical lens: ${focus}` : '',
            '',
            'Live Retrieved News Articles (strictly use ONLY these facts, dates, and publishers):',
            ...digestLines,
            '',
            'Write a concise, objective OSINT briefing with these four headings:',
            '1. Current Situation Overview',
            '2. Verified Recent Developments (include exact dates and publishers from the articles)',
            '3. Key Actors or Locations Mentioned',
            '4. Information Gaps to Verify Next',
            'Do not invent events, figures, URLs, or dates absent from the listed articles.',
          ]
            .filter(Boolean)
            .join('\n');

          const interaction = await ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: synthesisPrompt,
            system_instruction:
              'You are an objective open-source research analyst synthesizing factual intelligence briefings strictly from the live news articles provided by the server.',
            store: false,
          });
          summary = interaction.output_text?.trim() || '';
        } catch (aiErr) {
          const mapped = extractGeminiError(aiErr);
          notice = `Live headlines fetched directly (${mapped.status === 429 ? 'AI summary temporarily rate-limited' : 'AI summary unavailable'}).`;
        }
      } else {
        notice = 'Live headlines fetched directly from open news feeds.';
      }

      if (!summary) {
        summary = [
          '1. Live Retrieved Headlines',
          ...digestLines,
          '',
          '2. Source Note',
          'Open the cited links alongside this dispatch to inspect the full original reporting.',
        ].join('\n');
      }

      return {
        status: 200,
        data: {
          query: q,
          region,
          focus,
          summary,
          sources,
          notice,
          generatedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch live news feeds.';
      return { status: 502, data: { error: msg } };
    }
  }

  // Structured Field Note / Multi-Source Synthesis
  if (method === 'POST' && pathname === '/api/intel/brief') {
    const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
    const caseContext = typeof body.caseContext === 'string' ? body.caseContext.trim() : '';

    if (!notes || notes.length < 20) {
      return {
        status: 400,
        data: { error: 'Provide at least 20 characters of field notes or source text to analyze.' },
      };
    }
    if (notes.length > 15000) {
      return { status: 400, data: { error: 'Input notes must be under 15,000 characters.' } };
    }

    const ai = getGeminiClient(apiKey);
    if (!ai) {
      return {
        status: 503,
        data: {
          error: 'Note synthesis requires a configured GEMINI_API_KEY in Settings > Secrets.',
        },
      };
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `${caseContext ? `Case Context: ${caseContext}\n\n` : ''}Raw Field Notes / Transcripts:\n${notes}`,
        system_instruction:
          'You are a senior intelligence analyst extracting strictly factual structured takeaways from analyst notes. Never fabricate facts missing from the notes.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              executiveSummary: {
                type: 'string',
                description: 'Concise 2-4 sentence objective synthesis of the provided notes.',
              },
              keyEntities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    type: { type: 'string', description: 'Person, Organization, Location, Vessel, Domain, or Event' },
                    role: { type: 'string' },
                  },
                  required: ['name', 'type', 'role'],
                },
              },
              timeline: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    dateOrTime: { type: 'string' },
                    event: { type: 'string' },
                  },
                  required: ['dateOrTime', 'event'],
                },
              },
              contradictionsAndGaps: {
                type: 'array',
                items: { type: 'string' },
              },
              recommendedNextSteps: {
                type: 'array',
                items: { type: 'string' },
              },
              suggestedAdmiraltyNotes: {
                type: 'string',
                description: 'Guidance on what source reliability or corroboration checks are needed based on the text.',
              },
            },
            required: [
              'executiveSummary',
              'keyEntities',
              'timeline',
              'contradictionsAndGaps',
              'recommendedNextSteps',
              'suggestedAdmiraltyNotes',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);
      return {
        status: 200,
        data: {
          analysis: parsed,
          generatedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const mapped = extractGeminiError(err);
      return { status: mapped.status, data: { error: mapped.message } };
    }
  }

  // Workspace-Grounded AI Research Assistant
  if (method === 'POST' && pathname === '/api/intel/ask') {
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const documentsContext =
      typeof body.documentsContext === 'string' ? body.documentsContext.trim() : '';

    if (!question || question.length < 5) {
      return {
        status: 400,
        data: { error: 'Please enter a research question of at least 5 characters.' },
      };
    }
    if (question.length > 1000) {
      return { status: 400, data: { error: 'Question must be under 1,000 characters.' } };
    }
    if (documentsContext.length > 24000) {
      return { status: 400, data: { error: 'Workspace context exceeded limit.' } };
    }

    const ai = getGeminiClient(apiKey);
    if (!ai) {
      return {
        status: 503,
        data: {
          error: 'The AI Research Assistant requires a configured GEMINI_API_KEY in Settings > Secrets.',
        },
      };
    }

    try {
      const prompt = [
        'Collected Workspace Records (Country Dossiers, Research Notes, Sources):',
        documentsContext || 'No workspace records supplied.',
        '',
        `Analyst Question: ${question}`,
        '',
        'Respond concisely using clear headings:',
        '1. Answer (strictly grounded in the supplied workspace records)',
        '2. Evidence & Classification Check (distinguish verified facts from assumptions or single-source notes)',
        '3. Contradictions or Gaps',
        '4. Suggested Next Research Questions',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: prompt,
        system_instruction:
          'You are an institutional research assistant analyzing only the user-provided intelligence dossiers and research notes. Never invent facts, dates, or citations absent from the context.',
        store: false,
      });

      return {
        status: 200,
        data: {
          answer: interaction.output_text || 'No response generated from the supplied records.',
          generatedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const mapped = extractGeminiError(err);
      return { status: mapped.status, data: { error: mapped.message } };
    }
  }

  // AI Scenario & Forecast Generator
  if (method === 'POST' && pathname === '/api/ai/scenario') {
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const countryName =
      typeof body.countryName === 'string' ? body.countryName.trim() : 'Global';
    const countryContext =
      typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 8000) : '';
    const horizon =
      typeof body.horizon === 'string' ? body.horizon.trim().slice(0, 80) : '6–12 Months';
    const existingAssumptions =
      typeof body.existingAssumptions === 'string'
        ? body.existingAssumptions.trim().slice(0, 2000)
        : '';

    if (topic.length < 5) {
      return {
        status: 400,
        data: { error: 'Enter a scenario topic or forecast question (at least 5 characters).' },
      };
    }
    if (topic.length > 600) {
      return { status: 400, data: { error: 'Topic must be under 600 characters.' } };
    }

    const prompt = [
      `Target Country / Scope: ${countryName}`,
      `Forecast Horizon: ${horizon}`,
      `Scenario Question / Trigger: ${topic}`,
      existingAssumptions ? `Analyst Initial Assumptions:\n${existingAssumptions}` : '',
      countryContext ? `Dossier Context:\n${countryContext}` : '',
      '',
      'Produce 3 distinct, non-overlapping scenario branches:',
      '1. Base Case (most likely continuation)',
      '2. Downside / Stress Case (escalation or disruption)',
      '3. Upside / Stabilization Case (resilience or de-escalation)',
      'For each branch, explicitly separate core assumptions from projected outcomes, assign a realistic confidence level (High, Moderate, or Low), and give concrete observable watch indicators. Never fabricate fake classified data or false precision.',
    ]
      .filter(Boolean)
      .join('\n');

    const result = await runStructuredAi(
      apiKey,
      'You are a senior strategic foresight and geopolitical intelligence analyst. Build structured, assumption-explicit scenarios and forecasts grounded in open-source analytical reasoning.',
      prompt,
      {
        type: 'object',
        properties: {
          overview: { type: 'string', description: '2-3 sentence framing summary of the forecast question.' },
          scenarios: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                branchType: { type: 'string', description: 'Base Case, Stress / Escalation, or Stabilization' },
                horizon: { type: 'string' },
                confidence: { type: 'string', description: 'High, Moderate, or Low' },
                probabilityBand: { type: 'string', description: 'Qualitative/rough range such as 45-55%' },
                assumptions: { type: 'array', items: { type: 'string' } },
                projectedOutcomes: { type: 'array', items: { type: 'string' } },
                watchIndicators: { type: 'array', items: { type: 'string' } },
              },
              required: [
                'title',
                'branchType',
                'horizon',
                'confidence',
                'probabilityBand',
                'assumptions',
                'projectedOutcomes',
                'watchIndicators',
              ],
            },
          },
        },
        required: ['overview', 'scenarios'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // In-Depth AI Strategic Country Briefing Endpoint
  if (method === 'POST' && pathname === '/api/ai/country-brief') {
    const countryName = typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 120) : '';
    const isoCode = typeof body.isoCode === 'string' ? body.isoCode.trim().slice(0, 10) : '';
    const region = typeof body.region === 'string' ? body.region.trim().slice(0, 100) : '';
    const capital = typeof body.capital === 'string' ? body.capital.trim().slice(0, 100) : '';
    const existingOverview = typeof body.existingOverview === 'string' ? body.existingOverview.trim().slice(0, 1000) : '';
    const parametersSummary = typeof body.parametersSummary === 'string' ? body.parametersSummary.trim().slice(0, 3000) : '';

    if (!countryName) {
      return {
        status: 400,
        data: { error: 'Provide a country name to generate an intelligence briefing.' },
      };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a senior geopolitical research director at an international strategic intelligence desk. Synthesize an in-depth, rigorous, objective country intelligence dossier. Clearly distinguish verifiable structural facts from analytical outlooks. Provide rich, professional analytical substance without filler or speculation.',
      `Country: ${countryName} (${isoCode || 'N/A'})\nRegion: ${region || 'Global'}\nCapital: ${capital || 'N/A'}\n${
        existingOverview ? `Existing Overview: ${existingOverview}\n` : ''
      }${parametersSummary ? `Dossier Parameters:\n${parametersSummary}\n` : ''}
Generate:
1. An authoritative Executive Summary of the country's national posture.
2. Strategic Outlook (12-24 month projection across political stability and regional dynamics).
3. Geopolitical Vulnerabilities (critical choke points, external dependencies, trade leverage).
4. Critical Infrastructure & Maritime Corridors (key ports, energy nodes, freight routes).
5. Diplomatic & Security Stance (alliances, multilateral positioning, dispute vectors).
6. 3-4 Key Early Warning Watchpoints to monitor.
7. Analytical Confidence level ('High', 'Moderate', or 'Low') with a 1-sentence calibration rationale.`,
      {
        type: 'object',
        properties: {
          executiveSummary: { type: 'string' },
          strategicOutlook: { type: 'string' },
          geopoliticalVulnerabilities: { type: 'array', items: { type: 'string' } },
          criticalInfrastructure: { type: 'string' },
          diplomaticSecurityStance: { type: 'string' },
          keyWatchpoints: { type: 'array', items: { type: 'string' } },
          analystConfidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
          confidenceRationale: { type: 'string' },
        },
        required: [
          'executiveSummary',
          'strategicOutlook',
          'geopoliticalVulnerabilities',
          'criticalInfrastructure',
          'diplomaticSecurityStance',
          'keyWatchpoints',
          'analystConfidence',
          'confidenceRationale',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // AI What-If Simulation & Assumption Stress-Test
  if (method === 'POST' && pathname === '/api/ai/simulate') {
    const scenario = body.scenario as Record<string, unknown> | undefined;
    const shockPrompt = typeof body.shockPrompt === 'string' ? body.shockPrompt.trim() : '';
    const countryContext =
      typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 6000) : '';

    if (!scenario || typeof scenario.title !== 'string') {
      return {
        status: 400,
        data: { error: 'Valid scenario details are required to run a simulation.' },
      };
    }
    if (shockPrompt.length < 5) {
      return {
        status: 400,
        data: { error: 'Describe a shock, variable change, or stress event (at least 5 characters).' },
      };
    }
    if (shockPrompt.length > 600) {
      return {
        status: 400,
        data: { error: 'Simulation shock prompt must be under 600 characters.' },
      };
    }

    const assumptions = Array.isArray(scenario.assumptions)
      ? scenario.assumptions.slice(0, 12).join('\n- ')
      : '';
    const outcomes = Array.isArray(scenario.projectedOutcomes)
      ? scenario.projectedOutcomes.slice(0, 12).join('\n- ')
      : '';
    const indicators = Array.isArray(scenario.watchIndicators)
      ? scenario.watchIndicators.slice(0, 12).join('\n- ')
      : '';

    const prompt = [
      `Scenario: ${scenario.title} (Horizon: ${String(scenario.horizon || '6–12 Months')})`,
      `Existing Confidence: ${String(scenario.confidence || 'Moderate')}`,
      assumptions ? `Existing Assumptions:\n- ${assumptions}` : '',
      outcomes ? `Existing Projected Outcomes:\n- ${outcomes}` : '',
      indicators ? `Existing Watch Indicators:\n- ${indicators}` : '',
      countryContext ? `Country / Dossier Context:\n${countryContext}` : '',
      '',
      `INJECTED SHOCK / WHAT-IF VARIABLE:\n${shockPrompt}`,
      '',
      'Run a structured red-team simulation tracing which assumptions fail first, cascading 1st/2nd/3rd order effects across domains (Trade, Energy, Politics, Society, Maritime/Logistics, etc.), how the forecast shifts, updated confidence rating, and new early-warning indicators.',
    ]
      .filter(Boolean)
      .join('\n');

    const result = await runStructuredAi(
      apiKey,
      'You are an intelligence red-team simulation engine. Stress-test analyst scenarios against unexpected shocks with disciplined cause-and-effect reasoning and explicit uncertainty.',
      prompt,
      {
        type: 'object',
        properties: {
          simulationSummary: { type: 'string' },
          updatedConfidence: { type: 'string', description: 'High, Moderate, or Low' },
          forecastShift: { type: 'string' },
          brokenAssumptions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                assumption: { type: 'string' },
                whyItBreaks: { type: 'string' },
                severity: { type: 'string', description: 'Critical, Moderate, or Minor' },
              },
              required: ['assumption', 'whyItBreaks', 'severity'],
            },
          },
          cascadingEffects: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                order: { type: 'string', description: '1st Order, 2nd Order, or 3rd Order' },
                domain: { type: 'string' },
                effect: { type: 'string' },
              },
              required: ['order', 'domain', 'effect'],
            },
          },
          recommendedWatchIndicators: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'simulationSummary',
          'updatedConfidence',
          'forecastShift',
          'brokenAssumptions',
          'cascadingEffects',
          'recommendedWatchIndicators',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // AI Assumptions, Competing Explanations & Evidence Critique
  if (method === 'POST' && pathname === '/api/ai/assumptions') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : '';
    const facts = typeof body.facts === 'string' ? body.facts.trim().slice(0, 6000) : '';
    const existingAssumptions =
      typeof body.existingAssumptions === 'string'
        ? body.existingAssumptions.trim().slice(0, 3000)
        : '';
    const countryContext =
      typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 3000) : '';

    if (facts.length < 15 && existingAssumptions.length < 15 && title.length < 5) {
      return {
        status: 400,
        data: {
          error: 'Provide facts, assumptions, or a descriptive title (at least 15 characters) to analyze.',
        },
      };
    }

    const prompt = [
      title ? `Record Title: ${title}` : '',
      countryContext ? `Country Context: ${countryContext}` : '',
      facts ? `Documented Facts / Evidence:\n${facts}` : '',
      existingAssumptions ? `Current Analyst Assumptions:\n${existingAssumptions}` : '',
      '',
      'Perform a disciplined Analysis of Competing Hypotheses (ACH) & assumptions check:',
      '- Identify key explicit or hidden assumptions embedded in the claim/facts.',
      '- Propose plausible competing explanations or alternative hypotheses.',
      '- Highlight sharp unanswered intelligence questions to test those hypotheses.',
      '- Suggest the most accurate evidence classification strictly from: "Verified fact", "Multiple-source corroboration", "Single-source reporting", "Analytical inference", "Unverified claim", or "Hypothesis".',
    ]
      .filter(Boolean)
      .join('\n');

    const result = await runStructuredAi(
      apiKey,
      'You are an analytic tradecraft reviewer trained in Structured Analytic Techniques (SATs) and Analysis of Competing Hypotheses (ACH). Keep assessments crisp, unbiased, and free of speculation presented as fact.',
      prompt,
      {
        type: 'object',
        properties: {
          critiqueSummary: { type: 'string' },
          hiddenAssumptions: { type: 'array', items: { type: 'string' } },
          competingExplanations: { type: 'array', items: { type: 'string' } },
          unansweredQuestions: { type: 'array', items: { type: 'string' } },
          suggestedEvidenceClass: { type: 'string' },
        },
        required: [
          'critiqueSummary',
          'hiddenAssumptions',
          'competingExplanations',
          'unansweredQuestions',
          'suggestedEvidenceClass',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // AI SWOT, PESTLE, and Risk & Dependency Matrix Generator
  if (method === 'POST' && pathname === '/api/ai/matrix') {
    const mode = body.mode;
    const countryName =
      typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 100) : '';
    const countryContext =
      typeof body.countryContext === 'string' ? body.countryContext.trim().slice(0, 10000) : '';

    if (mode !== 'swot' && mode !== 'pestle' && mode !== 'risk') {
      return { status: 400, data: { error: 'Mode must be swot, pestle, or risk.' } };
    }
    if (!countryName) {
      return { status: 400, data: { error: 'Select a target country.' } };
    }

    if (mode === 'swot') {
      const result = await runStructuredAi(
        apiKey,
        'You are a strategic country analyst drafting concise, evidence-grounded SWOT boards.',
        `Draft a concise SWOT analysis (3 sharp bullet items per quadrant) for ${countryName} grounded in this dossier:\n${countryContext}`,
        {
          type: 'object',
          properties: {
            strengths: { type: 'array', items: { type: 'string' } },
            weaknesses: { type: 'array', items: { type: 'string' } },
            opportunities: { type: 'array', items: { type: 'string' } },
            threats: { type: 'array', items: { type: 'string' } },
          },
          required: ['strengths', 'weaknesses', 'opportunities', 'threats'],
        }
      );
      if (!result.ok) {
        return { status: result.status, data: { error: result.error } };
      }
      return { status: 200, data: { mode, data: result.data, generatedAt: new Date().toISOString() } };
    }

    if (mode === 'pestle') {
      const result = await runStructuredAi(
        apiKey,
        'You are a strategic country analyst drafting concise, evidence-grounded PESTLE boards.',
        `Draft a concise PESTLE analysis (2-3 sharp items per factor) for ${countryName} grounded in this dossier:\n${countryContext}`,
        {
          type: 'object',
          properties: {
            political: { type: 'array', items: { type: 'string' } },
            economic: { type: 'array', items: { type: 'string' } },
            social: { type: 'array', items: { type: 'string' } },
            technological: { type: 'array', items: { type: 'string' } },
            legal: { type: 'array', items: { type: 'string' } },
            environmental: { type: 'array', items: { type: 'string' } },
          },
          required: ['political', 'economic', 'social', 'technological', 'legal', 'environmental'],
        }
      );
      if (!result.ok) {
        return { status: result.status, data: { error: result.error } };
      }
      return { status: 200, data: { mode, data: result.data, generatedAt: new Date().toISOString() } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a geopolitical risk analyst identifying structural dependencies and vulnerabilities strictly grounded in the dossier.',
      `Identify 4 high-signal strategic risks or dependencies for ${countryName} based on this dossier:\n${countryContext}\nChoose domain strictly from: Political, Economic, Energy, Trade, Environmental, Maritime. Choose exposure and likelihood strictly from: High, Moderate, Low.`,
      {
        type: 'object',
        properties: {
          risks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                domain: { type: 'string' },
                subject: { type: 'string' },
                dependencyOrRisk: { type: 'string' },
                exposure: { type: 'string' },
                likelihood: { type: 'string' },
                mitigationNote: { type: 'string' },
              },
              required: ['domain', 'subject', 'dependencyOrRisk', 'exposure', 'likelihood', 'mitigationNote'],
            },
          },
        },
        required: ['risks'],
      }
    );
    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { mode, data: result.data, generatedAt: new Date().toISOString() } };
  }

  // AI Executive Brief & Forecast for Report Studio
  if (method === 'POST' && pathname === '/api/ai/executive-brief') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) : 'Intelligence Report';
    const sectionsText =
      typeof body.sectionsText === 'string' ? body.sectionsText.trim().slice(0, 18000) : '';

    if (sectionsText.length < 40) {
      return {
        status: 400,
        data: { error: 'Not enough report content to generate an executive brief.' },
      };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a chief intelligence editor producing executive-level summaries for senior decision-makers. Clearly separate facts, assumptions, and outlook; never invent unsupported statistics.',
      `Report Title: ${title}\n\nReport Content:\n${sectionsText}\n\nSynthesize:\n- 3–4 crisp Key Judgments\n- 2–4 Critical Assumptions\n- A concise Short-Term Forecast paragraph (6–12 month outlook grounded in the report)\n- 3–4 Watchlist Priorities`,
      {
        type: 'object',
        properties: {
          keyJudgments: { type: 'array', items: { type: 'string' } },
          criticalAssumptions: { type: 'array', items: { type: 'string' } },
          shortTermForecast: { type: 'string' },
          watchlistPriorities: { type: 'array', items: { type: 'string' } },
        },
        required: ['keyJudgments', 'criticalAssumptions', 'shortTermForecast', 'watchlistPriorities'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // Live Multi-Language Translation Endpoint (text, captions, dossiers, reports)
  if (method === 'POST' && pathname === '/api/ai/translate') {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const targetLanguage =
      typeof body.targetLanguage === 'string' ? body.targetLanguage.trim().slice(0, 60) : '';
    const sourceLanguage =
      typeof body.sourceLanguage === 'string' ? body.sourceLanguage.trim().slice(0, 60) : 'Auto';

    if (!text) {
      return { status: 400, data: { error: 'Provide text to translate.' } };
    }
    if (text.length > 16000) {
      return { status: 400, data: { error: 'Translation text must be under 16,000 characters.' } };
    }
    if (!targetLanguage) {
      return { status: 400, data: { error: 'Select a target language.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an expert diplomatic and intelligence translator. Produce accurate, natural, faithful translations preserving tone, technical terms, numbers, coordinates, dates, proper nouns, bullet markers, and line breaks. Do not summarize or add commentary inside translatedText.',
      `Source Language: ${sourceLanguage || 'Auto-detect'}\nTarget Language: ${targetLanguage}\n\nText to translate:\n${text}`,
      {
        type: 'object',
        properties: {
          translatedText: { type: 'string' },
          detectedLanguage: { type: 'string' },
        },
        required: ['translatedText', 'detectedLanguage'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...result.data,
        targetLanguage,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // Reliable Cross-Browser Voice Input Transcription (gemini-3.5-transcribe on v1beta)
  if (method === 'POST' && pathname === '/api/ai/transcribe') {
    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'audio/webm';
    const languageHint =
      typeof body.languageHint === 'string' ? body.languageHint.trim().slice(0, 60) : '';

    if (!audioBase64 || audioBase64.length < 32) {
      return {
        status: 400,
        data: { error: 'No audio recording was captured. Speak closer to the mic and try again.' },
      };
    }
    if (audioBase64.length > 10_000_000) {
      return {
        status: 400,
        data: { error: 'Audio recording is too large. Keep clips under 3 minutes.' },
      };
    }

    const baseMime = rawMime.split(';')[0].trim();
    const allowedMimes = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/ogg',
      'audio/aac',
      'audio/flac',
    ]);
    const mimeType = allowedMimes.has(baseMime) ? baseMime : 'audio/webm';

    const audioAi = getAudioGeminiClient(apiKey);
    if (!audioAi) {
      return {
        status: 503,
        data: {
          error: 'Voice transcription requires a configured GEMINI_API_KEY in Settings > Secrets.',
        },
      };
    }

    try {
      const prompt = languageHint && languageHint !== 'Auto-detect'
        ? `Transcribe this spoken audio accurately in its original language (likely ${languageHint}). Return only the plain transcript text with proper punctuation, no commentary or labels.`
        : 'Transcribe this spoken audio accurately in its original spoken language. Return only the plain transcript text with proper punctuation, no commentary or labels.';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: mimeType,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
      });

      const transcript = (interaction.output_text || '').trim();
      return {
        status: 200,
        data: {
          transcript,
          generatedAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      const mapped = extractGeminiError(err);
      return { status: mapped.status, data: { error: mapped.message } };
    }
  }

  // One-Click Automatic AI Data Entry
  if (method === 'POST' && pathname === '/api/ai/autofill') {
    const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 800) : '';
    const context =
      typeof body.context === 'string' ? body.context.trim().slice(0, 400) : '';

    if (!prompt || prompt.length < 2) {
      return {
        status: 400,
        data: { error: 'Provide a short topic, country name, or note to auto-fill.' },
      };
    }

    const specs: Record<
      string,
      { sys: string; user: string; schema: Record<string, unknown> }
    > = {
      case: {
        sys: 'You are a senior intelligence desk officer. Generate structured, realistic, neutral investigation case metadata based on the brief topic. Use plain professional language and never fabricate secret claims.',
        user: `Topic: ${prompt}${context ? `\nContext: ${context}` : ''}\nReturn a concise title, geographic region, priority (High, Elevated, or Routine), and a 2-sentence investigation scope summary.`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            region: { type: 'string' },
            priority: { type: 'string', enum: ['High', 'Elevated', 'Routine'] },
            summary: { type: 'string' },
          },
          required: ['title', 'region', 'priority', 'summary'],
        },
      },
      country: {
        sys: 'You are a geospatial and macroeconomic research analyst. Return accurate baseline country metadata including official ISO 3166-1 alpha-2 code, geographic region, capital city, capital latitude/longitude in decimal degrees, and a neutral 2-sentence strategic overview.',
        user: `Country / territory: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            isoCode: { type: 'string' },
            region: { type: 'string' },
            capital: { type: 'string' },
            lat: { type: 'number' },
            lng: { type: 'number' },
            overview: { type: 'string' },
          },
          required: ['name', 'isoCode', 'region', 'capital', 'lat', 'lng', 'overview'],
        },
      },
      research: {
        sys: 'You are an intelligence archivist cataloging open-source research notes. Produce a structured record with neutral tone, realistic evidence classification, suggested tags, and clear source citation fields without inventing fake URLs.',
        user: `Note / topic: ${prompt}${context ? `\nContext: ${context}` : ''}\nLeave sourceUrl empty unless the user explicitly included a valid URL.`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            source: { type: 'string' },
            sourceUrl: { type: 'string' },
            citationAuthor: { type: 'string' },
            citationYear: { type: 'string' },
            evidenceClass: {
              type: 'string',
              enum: [
                'Verified fact',
                'Multiple-source corroboration',
                'Single-source reporting',
                'Analytical inference',
                'Unverified claim',
                'Hypothesis',
              ],
            },
            tags: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
          },
          required: [
            'title',
            'source',
            'sourceUrl',
            'citationAuthor',
            'citationYear',
            'evidenceClass',
            'tags',
            'summary',
          ],
        },
      },
      timeline: {
        sys: 'You are a strategic chronologist structuring timeline events. Return an ISO date (YYYY-MM-DD, using today if unspecified), concise title, category, evidenceClass, sourceRef, and a neutral 1-2 sentence description.',
        user: `Event note: ${prompt}${context ? `\nContext: ${context}` : ''}\nCurrent UTC date: ${new Date().toISOString().slice(0, 10)}`,
        schema: {
          type: 'object',
          properties: {
            date: { type: 'string' },
            title: { type: 'string' },
            category: {
              type: 'string',
              enum: ['Political', 'Economic', 'Diplomatic', 'Infrastructure', 'Security', 'Environmental'],
            },
            evidenceClass: {
              type: 'string',
              enum: [
                'Verified fact',
                'Multiple-source corroboration',
                'Single-source reporting',
                'Analytical inference',
                'Unverified claim',
                'Hypothesis',
              ],
            },
            sourceRef: { type: 'string' },
            description: { type: 'string' },
          },
          required: ['date', 'title', 'category', 'evidenceClass', 'sourceRef', 'description'],
        },
      },
      humint: {
        sys: 'You are a HUMINT debrief officer creating a structured source-log draft using the Admiralty grading system (reliability A-F, credibility 1-6). Never invent real people names; use an uppercase callsign codename.',
        user: `Debrief note: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            codename: { type: 'string' },
            roleDescription: { type: 'string' },
            reliability: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F'] },
            credibility: { type: 'string', enum: ['1', '2', '3', '4', '5', '6'] },
            summary: { type: 'string' },
          },
          required: ['codename', 'roleDescription', 'reliability', 'credibility', 'summary'],
        },
      },
      ach: {
        sys: 'You are an intelligence methodologist designing an Analysis of Competing Hypotheses (ACH) matrix. Create 3 mutually exclusive hypotheses with Bayesian prior weights summing to 100, plus 4 starter diagnostic rows spanning Statement, Report, Assumption, and Absence of Evidence with pre-scored CC/C/I/II/N/A alignment across H1..H3.',
        user: `Analytical focus: ${prompt}${context ? `\nCountry / Workspace Context: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            question: { type: 'string' },
            hypotheses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  priorPct: { type: 'integer' },
                },
                required: ['label', 'priorPct'],
              },
            },
            starterRows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  statement: { type: 'string' },
                  infoType: {
                    type: 'string',
                    enum: ['Statement', 'Report', 'Assumption', 'Absence of Evidence'],
                  },
                  credibility: { type: 'string', enum: ['H', 'M', 'L'] },
                  sourceRef: { type: 'string' },
                  cellScores: {
                    type: 'array',
                    items: { type: 'string', enum: ['CC', 'C', 'I', 'II', 'N/A'] },
                  },
                },
                required: ['statement', 'infoType', 'credibility', 'sourceRef', 'cellScores'],
              },
            },
          },
          required: ['title', 'question', 'hypotheses', 'starterRows'],
        },
      },
      ach_row: {
        sys: 'You are an intelligence analyst structuring a single diagnostic evidence row for an Analysis of Competing Hypotheses (ACH) matrix.',
        user: `Raw observation: ${prompt}${context ? `\nMatrix context: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            statement: { type: 'string' },
            infoType: {
              type: 'string',
              enum: ['Statement', 'Report', 'Assumption', 'Absence of Evidence'],
            },
            credibility: { type: 'string', enum: ['H', 'M', 'L'] },
            sourceRef: { type: 'string' },
          },
          required: ['statement', 'infoType', 'credibility', 'sourceRef'],
        },
      },
      conclusion: {
        sys: 'You are a senior intelligence estimator drafting a structured Evidence-to-Conclusion record with calibrated confidence, percentage probability, explicit keystone assumptions, and observable disconfirming triggers.',
        user: `Analytical topic: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            conclusion: { type: 'string' },
            confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
            probabilityPct: { type: 'integer' },
            assumptions: { type: 'array', items: { type: 'string' } },
            disconfirmingIndicators: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'title',
            'conclusion',
            'confidence',
            'probabilityPct',
            'assumptions',
            'disconfirmingIndicators',
          ],
        },
      },
      evidence_link: {
        sys: 'You are an evidentiary reviewer formatting an evidence link entry with Admiralty source reliability (A-F), evidence class, and distinct independent source group name.',
        user: `Evidence note: ${prompt}${context ? `\nConclusion context: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            evidenceClass: {
              type: 'string',
              enum: [
                'Verified fact',
                'Multiple-source corroboration',
                'Single-source reporting',
                'Analytical inference',
                'Unverified claim',
                'Hypothesis',
              ],
            },
            reliability: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F'] },
            independentGroup: { type: 'string' },
            sourceRef: { type: 'string' },
          },
          required: ['label', 'evidenceClass', 'reliability', 'independentGroup', 'sourceRef'],
        },
      },
      backtest: {
        sys: 'You are a quantitative forecasting specialist converting a general topic into a sharp, binary, time-bound, verifiable forecast question with a calibrated point probability (1-99) and uncertainty band (rangeLow < predictedPct < rangeHigh).',
        user: `Forecast topic: ${prompt}${context ? `\nContext: ${context}` : ''}\nCurrent UTC date: ${new Date().toISOString().slice(0, 10)}`,
        schema: {
          type: 'object',
          properties: {
            question: { type: 'string' },
            horizon: { type: 'string' },
            predictedPct: { type: 'integer' },
            rangeLow: { type: 'integer' },
            rangeHigh: { type: 'integer' },
          },
          required: ['question', 'horizon', 'predictedPct', 'rangeLow', 'rangeHigh'],
        },
      },
      warning: {
        sys: 'You are a strategic early-warning duty officer structuring a measurable indicator alert across geopolitical, trade, energy, maritime, political, policy, diplomatic, or natural disaster domains.',
        user: `Signal / alert note: ${prompt}${context ? `\nCountry context: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            indicator: { type: 'string' },
            category: {
              type: 'string',
              enum: [
                'Economic deterioration',
                'Trade disruptions',
                'Energy crises',
                'Maritime & chokepoint disruptions',
                'Political instability',
                'Policy shifts',
                'Diplomatic tensions',
                'Natural disaster impacts',
              ],
            },
            severity: { type: 'string', enum: ['High', 'Elevated', 'Info'] },
            sourceReliability: { type: 'string', enum: ['A', 'B', 'C', 'D', 'E', 'F'] },
            sourceReported: { type: 'string' },
            previousBaseline: { type: 'string' },
            currentReading: { type: 'string' },
            changeNote: { type: 'string' },
          },
          required: [
            'title',
            'indicator',
            'category',
            'severity',
            'sourceReliability',
            'sourceReported',
            'previousBaseline',
            'currentReading',
            'changeNote',
          ],
        },
      },
      entity: {
        sys: 'You are an intelligence knowledge-graph modeler creating a clean graph node with canonical name, exact entity type, and concise analytical context note.',
        user: `Entity cue: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            type: {
              type: 'string',
              enum: [
                'Country',
                'Organization',
                'Public Institution',
                'Company',
                'Person',
                'Event',
                'Location',
                'Infrastructure',
                'Document',
                'Research Claim',
                'Source',
                'Vessel',
                'Domain',
              ],
            },
            notes: { type: 'string' },
          },
          required: ['name', 'type', 'notes'],
        },
      },
      link: {
        sys: 'You are an intelligence link analyst defining an evidence-backed relationship edge between two knowledge-graph entities.',
        user: `Relationship note: ${prompt}${context ? `\nEntities / Case context: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            relationship: { type: 'string' },
            confidence: { type: 'string', enum: ['Confirmed', 'Assessed', 'Possible'] },
            source: { type: 'string' },
            explanation: { type: 'string' },
          },
          required: ['relationship', 'confidence', 'source', 'explanation'],
        },
      },
      club_member: {
        sys: 'You are an intelligence desk roster coordinator drafting an analyst profile for the Users & Owner Club directory. Do not assign Owner tier; use Analyst, Senior Fellow, or Collaborator.',
        user: `Role / member cue: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            displayName: { type: 'string' },
            designation: { type: 'string' },
            unit: { type: 'string' },
            clubTier: { type: 'string', enum: ['Senior Fellow', 'Analyst', 'Collaborator'] },
            statusBadge: { type: 'string', enum: ['Active', 'On Mission', 'Offline'] },
            bio: { type: 'string' },
            specialties: { type: 'array', items: { type: 'string' } },
          },
          required: ['displayName', 'designation', 'unit', 'clubTier', 'statusBadge', 'bio', 'specialties'],
        },
      },
      geoint_pin: {
        sys: 'You are a GEOINT imagery and facility analyst returning accurate real-world decimal coordinates, standard facility category, confidence level, and neutral imagery cue note.',
        user: `Facility / location: ${prompt}${context ? `\nContext: ${context}` : ''}`,
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: {
              type: 'string',
              enum: [
                'Infrastructure',
                'Port',
                'Energy',
                'Border Crossing',
                'Logistics',
                'Diplomatic',
                'Agricultural',
                'Observation',
              ],
            },
            confidence: { type: 'string', enum: ['Verified', 'Probable', 'Unverified'] },
            lat: { type: 'number' },
            lng: { type: 'number' },
            notes: { type: 'string' },
          },
          required: ['title', 'category', 'confidence', 'lat', 'lng', 'notes'],
        },
      },
    };

    const spec = specs[kind];
    if (!spec) {
      return { status: 400, data: { error: 'Unsupported auto-fill entry type.' } };
    }

    const result = await runStructuredAi(apiKey, spec.sys, spec.user, spec.schema);
    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        kind,
        fields: result.data,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // AI ACH Diagnosticity & Matrix Scoring Assistant
  if (method === 'POST' && pathname === '/api/ai/ach-assist') {
    const mode = body.mode === 'evaluate_cells' ? 'evaluate_cells' : 'suggest_rows';
    const question =
      typeof body.question === 'string' ? body.question.trim().slice(0, 600) : '';
    const workspaceContext =
      typeof body.workspaceContext === 'string'
        ? body.workspaceContext.trim().slice(0, 6000)
        : '';
    const hypotheses = Array.isArray(body.hypotheses)
      ? (body.hypotheses as Array<{ id?: string; code?: string; label?: string }>)
          .slice(0, 8)
          .map((h, i) => ({
            id: String(h.id ?? ''),
            code: String(h.code ?? `H${i + 1}`),
            label: String(h.label ?? '').slice(0, 240),
          }))
      : [];
    const existingRows = Array.isArray(body.existingRows)
      ? (
          body.existingRows as Array<{
            id?: string;
            statement?: string;
            infoType?: string;
            credibility?: string;
          }>
        )
          .slice(0, 24)
          .map((r) => ({
            id: String(r.id ?? ''),
            statement: String(r.statement ?? '').slice(0, 280),
            infoType: String(r.infoType ?? 'Report'),
            credibility: String(r.credibility ?? 'M'),
          }))
      : [];

    if (!question || hypotheses.length < 2) {
      return { status: 400, data: { error: 'ACH question and at least 2 hypotheses are required.' } };
    }

    const hypLines = hypotheses.map((h) => `${h.code}: ${h.label}`).join('\n');

    if (mode === 'evaluate_cells') {
      const prompt = [
        `Analytical Question: ${question}`,
        `Hypotheses:\n${hypLines}`,
        `Evidence Rows to Evaluate:\n${existingRows
          .map((r) => `- [${r.id}] (${r.infoType}, Cred ${r.credibility}) ${r.statement}`)
          .join('\n')}`,
        workspaceContext ? `Workspace Evidence:\n${workspaceContext}` : '',
        'Score every row against every hypothesis code using CC, C, I, II, or N/A based on disconfirming diagnosticity rather than confirmation bias.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const result = await runStructuredAi(
        apiKey,
        'You are a structured-analytic techniques instructor evaluating Analysis of Competing Hypotheses (ACH) matrices. Emphasize falsification (I/II) where evidence contradicts a hypothesis.',
        prompt,
        {
          type: 'object',
          properties: {
            rationale: { type: 'string' },
            cellUpdates: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  rowId: { type: 'string' },
                  cellScores: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        hypCode: { type: 'string' },
                        score: { type: 'string', enum: ['CC', 'C', 'I', 'II', 'N/A'] },
                      },
                      required: ['hypCode', 'score'],
                    },
                  },
                },
                required: ['rowId', 'cellScores'],
              },
            },
          },
          required: ['rationale', 'cellUpdates'],
        }
      );

      if (!result.ok) {
        return { status: result.status, data: { error: result.error } };
      }
      return { status: 200, data: { mode, ...result.data, generatedAt: new Date().toISOString() } };
    }

    const prompt = [
      `Analytical Question: ${question}`,
      `Competing Hypotheses:\n${hypLines}`,
      existingRows.length > 0
        ? `Already Logged Evidence:\n${existingRows.map((r) => `- ${r.statement}`).join('\n')}`
        : '',
      workspaceContext ? `Workspace Evidence:\n${workspaceContext}` : '',
      'Propose 3 high-diagnosticity new rows (vary Statement, Report, Assumption, and Absence of Evidence) that sharply separate the hypotheses, along with CC/C/I/II/N/A scores per hypothesis code.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const result = await runStructuredAi(
      apiKey,
      'You are a structured-analytic techniques instructor specializing in Analysis of Competing Hypotheses (ACH). Generate non-redundant, disconfirming, diagnostic evidence rows and notable absences of expected evidence.',
      prompt,
      {
        type: 'object',
        properties: {
          suggestedRows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                statement: { type: 'string' },
                infoType: {
                  type: 'string',
                  enum: ['Statement', 'Report', 'Assumption', 'Absence of Evidence'],
                },
                credibility: { type: 'string', enum: ['H', 'M', 'L'] },
                sourceRef: { type: 'string' },
                cellScores: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      hypCode: { type: 'string' },
                      score: { type: 'string', enum: ['CC', 'C', 'I', 'II', 'N/A'] },
                    },
                    required: ['hypCode', 'score'],
                  },
                },
              },
              required: ['statement', 'infoType', 'credibility', 'sourceRef', 'cellScores'],
            },
          },
        },
        required: ['suggestedRows'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { mode, ...result.data, generatedAt: new Date().toISOString() } };
  }

  // AI Red-Team Devil's Advocate & Assumption Challenge Generator
  if (method === 'POST' && pathname === '/api/ai/redteam-critique') {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 300) : '';
    const conclusion =
      typeof body.conclusion === 'string' ? body.conclusion.trim().slice(0, 2000) : '';
    const confidence =
      typeof body.confidence === 'string' ? body.confidence.trim() : 'Moderate';
    const probabilityPct = Number(body.probabilityPct ?? 60);
    const supportingSummary =
      typeof body.supportingSummary === 'string'
        ? body.supportingSummary.trim().slice(0, 4000)
        : '';
    const contradictorySummary =
      typeof body.contradictorySummary === 'string'
        ? body.contradictorySummary.trim().slice(0, 4000)
        : '';
    const assumptions = Array.isArray(body.assumptions)
      ? (body.assumptions as string[]).slice(0, 12)
      : [];
    const disconfirmingIndicators = Array.isArray(body.disconfirmingIndicators)
      ? (body.disconfirmingIndicators as string[]).slice(0, 12)
      : [];

    if (!title || !conclusion) {
      return {
        status: 400,
        data: { error: 'Provide an analytical conclusion headline and judgment first.' },
      };
    }

    const prompt = [
      `Conclusion Headline: ${title}`,
      `Judgment (${confidence} confidence, ${probabilityPct}%): ${conclusion}`,
      `Supporting Evidence:\n${supportingSummary || 'None linked'}`,
      `Contradictory Evidence:\n${contradictorySummary || 'None linked'}`,
      `Current Assumptions:\n${assumptions.join('\n') || 'None'}`,
      `Current Disconfirming Triggers:\n${disconfirmingIndicators.join('\n') || 'None'}`,
    ].join('\n\n');

    const result = await runStructuredAi(
      apiKey,
      'You are an institutional Red-Team Devil’s Advocate reviewing intelligence judgments for confirmation bias, circular reporting, brittle assumptions, and overconfidence. Provide sharp, falsifiable challenges and missing assumptions/triggers.',
      prompt,
      {
        type: 'object',
        properties: {
          critique: { type: 'string' },
          weakestAssumption: { type: 'string' },
          alternativeHypothesis: { type: 'string' },
          disconfirmingTrigger: { type: 'string' },
          suggestedAssumptions: { type: 'array', items: { type: 'string' } },
          suggestedDisconfirmingIndicators: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'critique',
          'weakestAssumption',
          'alternativeHypothesis',
          'disconfirmingTrigger',
          'suggestedAssumptions',
          'suggestedDisconfirmingIndicators',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // Meridian AI Directorate — 8 Specialized Evidence-Linked Analyst Workflows
  if (method === 'POST' && pathname === '/api/ai/directorate') {
    const roleId = typeof body.roleId === 'string' ? body.roleId.trim() : '';
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 1200) : '';
    const scopeLabel = typeof body.scopeLabel === 'string' ? body.scopeLabel.trim().slice(0, 140) : 'Full Workspace';
    const evidenceContext =
      typeof body.evidenceContext === 'string' ? body.evidenceContext.trim().slice(0, 22000) : '';

    const roleSpecs: Record<string, { label: string; sys: string }> = {
      strategic: {
        label: 'Strategic Analyst',
        sys: 'You are the Strategic Analyst in an institutional intelligence directorate. Synthesize geopolitical, diplomatic, and long-horizon strategic assessments strictly grounded in the provided workspace records. Separate facts, inferences, and unknowns.',
      },
      osint: {
        label: 'OSINT Researcher',
        sys: 'You are the OSINT Researcher in an institutional intelligence directorate. Organize, evaluate, and corroborate public open-source records using Admiralty reliability logic. Flag single-source claims, missing provenance, and verification leads.',
      },
      geoint: {
        label: 'GEOINT Analyst',
        sys: 'You are the GEOINT Analyst in an institutional intelligence directorate. Interpret geographic coordinates, ports, corridors, infrastructure nodes, terrain context, and spatial dependencies strictly from the provided records.',
      },
      economic: {
        label: 'Economic Analyst',
        sys: 'You are the Economic Analyst in an institutional intelligence directorate. Examine trade relationships, macro indicators, energy/fiscal dependencies, and supply concentration strictly grounded in the supplied workspace data.',
      },
      risk: {
        label: 'Risk Analyst',
        sys: 'You are the Risk Analyst in an institutional intelligence directorate. Evaluate structural vulnerabilities, chokepoint exposure, cascading disruption risks, and uncertainty bands (low/base/high).',
      },
      redteam: {
        label: 'Red-Team Analyst',
        sys: 'You are the Red-Team Analyst in an institutional intelligence directorate. Rigorously challenge core assumptions, expose confirmation bias, flag contradictions, and construct plausible alternative explanations grounded in the supplied evidence.',
      },
      document: {
        label: 'Document Analyst',
        sys: 'You are the Document Analyst in an institutional intelligence directorate. Cross-reference research documents, extracted facts, tables, dates, and entities. Highlight cross-document corroboration and direct contradictions.',
      },
      editorial: {
        label: 'Editorial Analyst',
        sys: 'You are the Editorial Analyst in an institutional intelligence directorate. Audit analytical consistency, citation traceability, evidence grading accuracy, clarity, and decision-maker readiness.',
      },
    };

    const spec = roleSpecs[roleId];
    if (!spec) {
      return { status: 400, data: { error: 'Select one of the 8 valid directorate workflows.' } };
    }
    if (question.length < 5) {
      return { status: 400, data: { error: 'Enter a focused task or question (at least 5 characters).' } };
    }

    const prompt = [
      `Workflow Role: ${spec.label}`,
      `Scope: ${scopeLabel}`,
      `Task / Analytical Question:\n${question}`,
      '',
      'Shared Workspace Evidence Repository (cite exact refId, refType, and title from these entries only):',
      evidenceContext || 'No workspace records supplied.',
      '',
      'Return a structured, evidence-linked assessment. Every citation MUST correspond to a real record from the supplied repository. Never fabricate URLs, refIds, or classified claims.',
    ].join('\n');

    const result = await runStructuredAi(apiKey, spec.sys, prompt, {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Crisp 2-4 sentence executive takeaway.' },
        confidenceRating: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
        findings: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              detail: { type: 'string' },
              confidence: { type: 'string', enum: ['High', 'Moderate', 'Low'] },
            },
            required: ['heading', 'detail', 'confidence'],
          },
        },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              refId: { type: 'string' },
              refType: { type: 'string' },
              title: { type: 'string' },
              evidenceNote: { type: 'string' },
            },
            required: ['refId', 'refType', 'title', 'evidenceNote'],
          },
        },
        gapsAndUncertainties: { type: 'array', items: { type: 'string' } },
        recommendedActions: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'summary',
        'confidenceRating',
        'findings',
        'citations',
        'gapsAndUncertainties',
        'recommendedActions',
      ],
    });

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }

    return {
      status: 200,
      data: {
        roleId,
        roleLabel: spec.label,
        scopeLabel,
        ...result.data,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // Advanced Research & Document Intelligence — Ingestion, OCR, Table & Entity Extraction
  if (method === 'POST' && pathname === '/api/ai/ingest-document') {
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 180) : 'Uploaded Document';
    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'text/plain';
    const textContent = typeof body.textContent === 'string' ? body.textContent.trim().slice(0, 20000) : '';
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';

    if (!textContent && !fileBase64) {
      return { status: 400, data: { error: 'Provide document text or an uploaded file to analyze.' } };
    }
    if (fileBase64.length > 10_000_000) {
      return { status: 400, data: { error: 'Uploaded file is too large. Please keep files under 7 MB.' } };
    }

    const ai = getGeminiClient(apiKey);
    if (!ai) {
      return {
        status: 503,
        data: {
          error: 'Document intelligence requires a configured GEMINI_API_KEY in Settings > Secrets.',
        },
      };
    }

    try {
      const instructions = [
        `Analyze this uploaded research document titled "${fileName}".`,
        'Extract accurately:',
        '- concise title and summary of verified factual claims',
        '- key assumptions or analytical caveats',
        '- named entities (Person, Organization, Public Institution, Company, Country, Infrastructure, Vessel, Event)',
        '- important dates or reporting timeframes',
        '- geographic locations mentioned',
        '- any structured tables found (with headers and row arrays, empty array if none)',
        '- a clean plain-text excerpt/OCR reading (max 1500 chars)',
        '- suggestedEvidenceClass strictly from: "Verified fact", "Multiple-source corroboration", "Single-source reporting", "Analytical inference", "Unverified claim", or "Hypothesis"',
        '- suggested tags (3-6 lowercase keywords)',
      ].join('\n');

      const inputContent = fileBase64
        ? [
            rawMime.startsWith('image/')
              ? {
                  type: 'image' as const,
                  mime_type: rawMime,
                  data: fileBase64,
                }
              : {
                  type: 'document' as const,
                  mime_type: rawMime === 'application/pdf' ? 'application/pdf' : rawMime,
                  data: fileBase64,
                },
            { type: 'text' as const, text: instructions },
          ]
        : `${instructions}\n\nDocument Content:\n${textContent}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputContent,
        system_instruction:
          'You are a precision document intelligence and OCR extraction analyst. Extract strictly facts, tables, dates, locations, and entities visible in the supplied document. Never invent missing figures or URLs.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              summaryFacts: { type: 'string' },
              assumptions: { type: 'string' },
              unansweredQuestion: { type: 'string' },
              suggestedEvidenceClass: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
              rawExcerpt: { type: 'string' },
              entities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    type: { type: 'string' },
                  },
                  required: ['name', 'type'],
                },
              },
              dates: { type: 'array', items: { type: 'string' } },
              locations: { type: 'array', items: { type: 'string' } },
              tables: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    headers: { type: 'array', items: { type: 'string' } },
                    rows: {
                      type: 'array',
                      items: { type: 'array', items: { type: 'string' } },
                    },
                  },
                  required: ['title', 'headers', 'rows'],
                },
              },
            },
            required: [
              'title',
              'summaryFacts',
              'assumptions',
              'unansweredQuestion',
              'suggestedEvidenceClass',
              'tags',
              'rawExcerpt',
              'entities',
              'dates',
              'locations',
              'tables',
            ],
          },
        },
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      return {
        status: 200,
        data: { extracted: parsed, fileName, generatedAt: new Date().toISOString() },
      };
    } catch (err) {
      const mapped = extractGeminiError(err);
      return { status: mapped.status, data: { error: mapped.message } };
    }
  }

  // Semantic Library Search returning ranked cited passages
  if (method === 'POST' && pathname === '/api/ai/semantic-search') {
    const q = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : '';
    const documents = Array.isArray(body.documents) ? body.documents.slice(0, 40) : [];

    if (q.length < 4) {
      return { status: 400, data: { error: 'Enter a search query of at least 4 characters.' } };
    }
    if (documents.length === 0) {
      return { status: 200, data: { hits: [], overview: 'No documents in the library to search.' } };
    }

    const digest = documents
      .map((d: Record<string, unknown>, idx: number) =>
        `[${idx + 1}] id=${String(d.id || '')} | title=${String(d.title || '')} | class=${String(d.evidenceClass || '')} | text=${String(d.text || '').slice(0, 550)}`
      )
      .join('\n');

    const result = await runStructuredAi(
      apiKey,
      'You are a precision semantic retrieval engine for an intelligence research archive. Rank the most relevant documents and quote exact supporting passages from the provided text. Never fabricate document IDs or quotes.',
      `Query: "${q}"\n\nLibrary Documents:\n${digest}\n\nReturn up to 8 ranked hits referencing only exact id and title values above, each with a concise supporting passage and why it matches.`,
      {
        type: 'object',
        properties: {
          overview: { type: 'string' },
          hits: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                itemId: { type: 'string' },
                title: { type: 'string' },
                relevanceScore: { type: 'number' },
                passage: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['itemId', 'title', 'relevanceScore', 'passage', 'reason'],
            },
          },
        },
        required: ['overview', 'hits'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return { status: 200, data: { ...result.data, generatedAt: new Date().toISOString() } };
  }

  // AI Synthesis for 15 Country Intelligence Parameters
  if (method === 'POST' && pathname === '/api/ai/parameter-synthesize') {
    const countryName =
      typeof body.countryName === 'string' ? body.countryName.trim().slice(0, 120) : '';
    const isoCode =
      typeof body.isoCode === 'string' ? body.isoCode.trim().toUpperCase().slice(0, 6) : '';
    const region = typeof body.region === 'string' ? body.region.trim().slice(0, 120) : '';
    const capital = typeof body.capital === 'string' ? body.capital.trim().slice(0, 120) : '';
    const parameterKey =
      typeof body.parameterKey === 'string' ? body.parameterKey.trim().slice(0, 64) : '';
    const parameterLabel =
      typeof body.parameterLabel === 'string' ? body.parameterLabel.trim().slice(0, 160) : '';
    const existingNotes =
      typeof body.existingNotes === 'string' ? body.existingNotes.trim().slice(0, 1600) : '';
    const existingSources =
      typeof body.existingSources === 'string' ? body.existingSources.trim().slice(0, 400) : '';
    const overview = typeof body.overview === 'string' ? body.overview.trim().slice(0, 1000) : '';

    if (!countryName || !parameterLabel) {
      return {
        status: 400,
        data: { error: 'countryName and parameterLabel are required.' },
      };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are a senior country intelligence analyst preparing concise, factual, source-grounded baseline notes for a 15-parameter geopolitical dossier. Never fabricate secret citations. Reference reputable public datasets (World Bank, UN, IEA, IMF, SIPRI, OpenStreetMap, CIA World Factbook, national statistical offices) where appropriate.',
      `Country: ${countryName} (${isoCode || 'N/A'}) | Region: ${region || 'N/A'} | Capital: ${capital || 'N/A'}\nCountry Overview: ${overview || 'None'}\nParameter [${parameterKey || 'param'}]: ${parameterLabel}\nExisting Analyst Notes: ${existingNotes || 'None'}\nExisting Sources: ${existingSources || 'None'}\n\nSynthesize an authoritative, concise 3-5 sentence baseline note for this parameter, classify its evidence confidence honestly using one of the allowed enum labels, and suggest relevant public authoritative sources.`,
      {
        type: 'object',
        properties: {
          notes: { type: 'string' },
          evidenceClass: {
            type: 'string',
            enum: [
              'Verified fact',
              'Multiple-source corroboration',
              'Single-source reporting',
              'Analytical inference',
              'Unverified claim',
              'Hypothesis',
            ],
          },
          sources: { type: 'string' },
        },
        required: ['notes', 'evidenceClass', 'sources'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...result.data,
        parameterKey,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  // Automated Daily Intelligence Fusion Dispatch ("Intels" Hub)
  if (method === 'POST' && pathname === '/api/ai/daily-intel-dispatch') {
    const targetDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
        ? body.date.trim()
        : new Date().toISOString().slice(0, 10);
    const newsItems = Array.isArray(body.news) ? body.news.slice(0, 20) : [];
    const alerts = Array.isArray(body.alerts) ? body.alerts.slice(0, 20) : [];
    const osintLeads = Array.isArray(body.osint) ? body.osint.slice(0, 20) : [];
    const geointPins = Array.isArray(body.geoint) ? body.geoint.slice(0, 20) : [];
    const humintNotes = Array.isArray(body.humint) ? body.humint.slice(0, 20) : [];
    const countries = Array.isArray(body.countries) ? body.countries.slice(0, 12) : [];

    const parseRssTitles = (xml: string, max = 6): string[] =>
      Array.from(xml.matchAll(/<title>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?<\/title>/g))
        .map((m) => (m[1] || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim())
        .filter((t) => t && !t.startsWith('Google News') && !t.includes('when:1d') && !t.includes('when:2d'))
        .slice(0, max);

    // Pull real public global databases & surface-web advisories in parallel
    const liveFeedsUsed: string[] = [];
    let geoNewsLines: string[] = [];
    let cyberDarkWebLines: string[] = [];
    let cisaKevLines: string[] = [];
    let usgsQuakeLines: string[] = [];
    let econEnergyLines: string[] = [];

    const [geoRss, cyberRss, econRss, cisaResp, usgsResp] = await Promise.allSettled([
      fetch(
        'https://news.google.com/rss/search?q=geopolitics+OR+conflict+OR+military+OR+diplomacy+when:1d&hl=en-US&gl=US&ceid=US:en',
        { signal: AbortSignal.timeout(6500) }
      ),
      fetch(
        'https://news.google.com/rss/search?q=%22data+breach%22+OR+%22ransomware%22+OR+%22dark+web%22+OR+%22cyberattack%22+when:2d&hl=en-US&gl=US&ceid=US:en',
        { signal: AbortSignal.timeout(6500) }
      ),
      fetch(
        'https://news.google.com/rss/search?q=%22global+trade%22+OR+%22sanctions%22+OR+%22energy+supply%22+OR+maritime+when:1d&hl=en-US&gl=US&ceid=US:en',
        { signal: AbortSignal.timeout(6500) }
      ),
      fetch(
        'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json',
        { signal: AbortSignal.timeout(6500) }
      ),
      fetch(
        'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson',
        { signal: AbortSignal.timeout(6500) }
      ),
    ]);

    if (geoRss.status === 'fulfilled' && geoRss.value.ok) {
      try {
        geoNewsLines = parseRssTitles(await geoRss.value.text(), 6);
        if (geoNewsLines.length > 0) liveFeedsUsed.push('Google News Geopolitics RSS');
      } catch {
        // Ignore parse errors
      }
    }
    if (cyberRss.status === 'fulfilled' && cyberRss.value.ok) {
      try {
        cyberDarkWebLines = parseRssTitles(await cyberRss.value.text(), 6);
        if (cyberDarkWebLines.length > 0) liveFeedsUsed.push('Public Breach & Dark-Web Advisory RSS');
      } catch {
        // Ignore parse errors
      }
    }
    if (econRss.status === 'fulfilled' && econRss.value.ok) {
      try {
        econEnergyLines = parseRssTitles(await econRss.value.text(), 5);
        if (econEnergyLines.length > 0) liveFeedsUsed.push('Global Economy & Energy RSS');
      } catch {
        // Ignore parse errors
      }
    }
    if (cisaResp.status === 'fulfilled' && cisaResp.value.ok) {
      try {
        const cisaJson = (await cisaResp.value.json()) as {
          vulnerabilities?: Array<{
            cveID?: string;
            vendorProject?: string;
            product?: string;
            vulnerabilityName?: string;
            dateAdded?: string;
          }>;
        };
        const vulns = Array.isArray(cisaJson.vulnerabilities) ? cisaJson.vulnerabilities : [];
        const recent = vulns
          .slice()
          .sort((a, b) => String(b.dateAdded || '').localeCompare(String(a.dateAdded || '')))
          .slice(0, 5);
        cisaKevLines = recent.map(
          (v) =>
            `${v.cveID || 'CVE'} (${v.vendorProject || ''} ${v.product || ''}): ${v.vulnerabilityName || ''} [added ${v.dateAdded || 'recent'}]`
        );
        if (cisaKevLines.length > 0) liveFeedsUsed.push('CISA Known Exploited Vulnerabilities (KEV)');
      } catch {
        // Ignore parse errors
      }
    }
    if (usgsResp.status === 'fulfilled' && usgsResp.value.ok) {
      try {
        const usgsJson = (await usgsResp.value.json()) as {
          features?: Array<{
            properties?: { mag?: number; place?: string; time?: number };
          }>;
        };
        const feats = Array.isArray(usgsJson.features) ? usgsJson.features : [];
        usgsQuakeLines = feats.slice(0, 5).map((f) => {
          const p = f.properties || {};
          return `M${typeof p.mag === 'number' ? p.mag.toFixed(1) : '?'} earthquake — ${p.place || 'Unknown region'}`;
        });
        if (usgsQuakeLines.length > 0) liveFeedsUsed.push('USGS Global Earthquakes M4.5+ GeoJSON');
      } catch {
        // Ignore parse errors
      }
    }

    const deskNewsText = newsItems
      .map((n: unknown, i: number) => {
        const rec = n as Record<string, unknown>;
        return `[DESK-NEWS-${i + 1}] ${String(rec.title || '')} (${String(rec.source || 'Open source')})`;
      })
      .join('\n');

    const alertsText =
      alerts
        .map((a: unknown, i: number) => {
          const rec = a as Record<string, unknown>;
          return `[ALERT-${i + 1}] ${String(rec.domain || '')} · ${String(rec.title || '')} (${String(rec.severity || 'Elevated')})`;
        })
        .join('\n') || 'No active high-severity alerts logged.';

    const osintText =
      osintLeads
        .map((o: unknown, i: number) => {
          const rec = o as Record<string, unknown>;
          return `[OSINT-${i + 1}] ${String(rec.title || '')} — ${String(rec.summary || '').slice(0, 180)}`;
        })
        .join('\n') || 'Routine open-source monitoring.';

    const geointText =
      geointPins
        .map((g: unknown, i: number) => {
          const rec = g as Record<string, unknown>;
          return `[GEOINT-${i + 1}] ${String(rec.title || '')} (${String(rec.category || '')}) @ ${String(rec.lat || '')}, ${String(rec.lng || '')}`;
        })
        .join('\n') || 'No newly tagged GEOINT anomalies.';

    const humintText =
      humintNotes
        .map((h: unknown, i: number) => {
          const rec = h as Record<string, unknown>;
          return `[HUMINT-${i + 1}] ${String(rec.alias || 'Field Source')} (${String(rec.reliability || 'C')}${String(rec.credibility || '3')}): ${String(rec.summary || '').slice(0, 180)}`;
        })
        .join('\n') || 'No newly filed HUMINT contact reports.';

    const watchText =
      countries
        .map((c: unknown) => {
          const rec = c as Record<string, unknown>;
          return `${String(rec.name || '')} (${String(rec.isoCode || '')}, ${String(rec.region || '')})`;
        })
        .join(', ') || 'Global strategic watchlist';

    const liveDataSection = [
      geoNewsLines.length ? `LIVE GEOPOLITICS RSS (Verified Live Data):\n${geoNewsLines.map((l) => `- ${l}`).join('\n')}` : '',
      econEnergyLines.length ? `LIVE ECONOMY / TRADE / ENERGY RSS (Verified Live Data):\n${econEnergyLines.map((l) => `- ${l}`).join('\n')}` : '',
      cyberDarkWebLines.length ? `LIVE PUBLIC BREACH & DARK-WEB EXPOSURE ADVISORIES (Verified Live Data):\n${cyberDarkWebLines.map((l) => `- ${l}`).join('\n')}` : '',
      cisaKevLines.length ? `CISA KNOWN EXPLOITED VULNERABILITIES DATABASE (Verified Live Data):\n${cisaKevLines.map((l) => `- ${l}`).join('\n')}` : '',
      usgsQuakeLines.length ? `USGS GLOBAL SEISMIC HAZARDS M4.5+ (Verified Live Data):\n${usgsQuakeLines.map((l) => `- ${l}`).join('\n')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const result = await runStructuredAi(
      apiKey,
      'You are the Senior Duty Officer producing the automated Daily All-Source Intelligence Fusion Dispatch ("INTELS"). You strictly separate REAL verified live database items from analytical assumptions. Never pretend to have accessed private Tor/.onion dark web marketplaces directly — only reference publicly indexed cyber/breach/dark-web exposure advisories and CISA KEV vulnerabilities provided below, and explicitly mark every inferred projection or gap-fill item with basis "Analytical Assumption".',
      `Report Date: ${targetDate}\nWatchlist Countries: ${watchText}\n\n${liveDataSection || 'No external live feeds reachable; mark projections as Analytical Assumption.'}\n\n${deskNewsText ? `WORKSPACE NEWS:\n${deskNewsText}\n\n` : ''}EARLY WARNING ALERTS:\n${alertsText}\n\nOSINT:\n${osintText}\n\nGEOINT:\n${geointText}\n\nHUMINT:\n${humintText}\n\nGenerate:\n1. headline, threatLevel, executiveSummary, confidenceNote (explicitly state what came from real live databases vs. assumptions and note that only public surface-web/advisory databases are queried, not direct .onion marketplaces).\n2. streamDigests for NEWS, ALERTS, OSINT, GEOINT, and HUMINT.\n3. categorizedItems: 8 to 14 structured entries categorized across "Geopolitics", "Cyber & Dark-Web Exposure", "Military & Security", "Economy & Trade", "Energy & Infrastructure", and "Humanitarian & Hazards". For EVERY item set basis strictly to "Verified Live Data" (if taken directly from the live feeds above), "Desk Record" (if from workspace records), or "Analytical Assumption" (if inferred/projected). Include the real source name.\n4. priorityWatchpoints and recommendedActions.`,
      {
        type: 'object',
        properties: {
          headline: { type: 'string' },
          threatLevel: { type: 'string', enum: ['Low', 'Guarded', 'Elevated', 'High', 'Critical'] },
          executiveSummary: { type: 'string' },
          streamDigests: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                stream: {
                  type: 'string',
                  enum: ['NEWS', 'ALERTS', 'OSINT', 'GEOINT', 'HUMINT'],
                },
                status: { type: 'string', enum: ['Normal', 'Elevated', 'Urgent'] },
                summary: { type: 'string' },
                keyItems: { type: 'array', items: { type: 'string' } },
              },
              required: ['stream', 'status', 'summary', 'keyItems'],
            },
          },
          categorizedItems: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                category: {
                  type: 'string',
                  enum: [
                    'Geopolitics',
                    'Cyber & Dark-Web Exposure',
                    'Military & Security',
                    'Economy & Trade',
                    'Energy & Infrastructure',
                    'Humanitarian & Hazards',
                  ],
                },
                title: { type: 'string' },
                summary: { type: 'string' },
                basis: {
                  type: 'string',
                  enum: ['Verified Live Data', 'Desk Record', 'Analytical Assumption'],
                },
                source: { type: 'string' },
                severity: {
                  type: 'string',
                  enum: ['Low', 'Elevated', 'High', 'Critical'],
                },
              },
              required: ['category', 'title', 'summary', 'basis', 'source', 'severity'],
            },
          },
          priorityWatchpoints: { type: 'array', items: { type: 'string' } },
          recommendedActions: { type: 'array', items: { type: 'string' } },
          confidenceNote: { type: 'string' },
        },
        required: [
          'headline',
          'threatLevel',
          'executiveSummary',
          'streamDigests',
          'categorizedItems',
          'priorityWatchpoints',
          'recommendedActions',
          'confidenceNote',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: {
        ...result.data,
        date: targetDate,
        generatedAt: new Date().toISOString(),
        automated: Boolean(body.automated),
        liveFeedsUsed,
        sourceCounts: {
          news: geoNewsLines.length + econEnergyLines.length + newsItems.length,
          cyber: cyberDarkWebLines.length + cisaKevLines.length,
          alerts: alerts.length + usgsQuakeLines.length,
          osint: osintLeads.length,
          geoint: geointPins.length + usgsQuakeLines.length,
          humint: humintNotes.length,
        },
      },
    };
  }

  // Live Public Data Service: World Bank Open Data Indicators
  if (method === 'GET' && pathname === '/api/live/country') {
    const rawIso = typeof query.iso === 'string' ? query.iso.trim().toUpperCase() : '';
    if (!/^[A-Z]{2,3}$/.test(rawIso)) {
      return { status: 400, data: { error: 'Provide a valid 2- or 3-letter ISO country code.' } };
    }

    const indicatorDefs = [
      {
        code: 'SP.POP.TOTL',
        category: 'Demographics',
        label: 'Population (World Bank)',
        format: (v: number) =>
          v >= 1_000_000
            ? `${(v / 1_000_000).toFixed(2)}M`
            : v >= 1_000
            ? `${Math.round(v / 1_000).toLocaleString()}k`
            : String(Math.round(v)),
        unit: 'people',
      },
      {
        code: 'NY.GDP.MKTP.CD',
        category: 'Economy',
        label: 'GDP (Current USD)',
        format: (v: number) =>
          v >= 1_000_000_000
            ? `$${(v / 1_000_000_000).toFixed(2)}B`
            : `$${(v / 1_000_000).toFixed(1)}M`,
        unit: 'USD',
      },
      {
        code: 'EG.ELC.ACCS.ZS',
        category: 'Energy',
        label: 'Electricity Access',
        format: (v: number) => `${v.toFixed(1)}%`,
        unit: 'of population',
      },
      {
        code: 'AG.LND.FRST.ZS',
        category: 'Environment',
        label: 'Forest Area',
        format: (v: number) => `${v.toFixed(1)}%`,
        unit: 'of land area',
      },
      {
        code: 'SP.URB.TOTL.IN.ZS',
        category: 'Demographics',
        label: 'Urban Population Share',
        format: (v: number) => `${v.toFixed(1)}%`,
        unit: 'of total',
      },
    ];

    try {
      const results = await Promise.all(
        indicatorDefs.map(async (def) => {
          const url = `https://api.worldbank.org/v2/country/${encodeURIComponent(rawIso)}/indicator/${def.code}?format=json&per_page=8`;
          const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
          if (!resp.ok) return null;
          const json = (await resp.json()) as unknown;
          if (!Array.isArray(json) || !Array.isArray(json[1])) return null;
          const latest = (json[1] as Array<{ value: number | null; date: string }>).find(
            (row) => row && typeof row.value === 'number'
          );
          if (!latest || typeof latest.value !== 'number') return null;
          return {
            category: def.category,
            label: def.label,
            value: def.format(latest.value),
            unit: def.unit,
            year: String(latest.date),
            source: 'World Bank Open Data (Live)',
          };
        })
      );

      const indicators = results.filter(Boolean);
      if (indicators.length === 0) {
        return {
          status: 404,
          data: { error: `No live World Bank indicators found for ISO code ${rawIso}.` },
        };
      }
      return {
        status: 200,
        data: { iso: rawIso, indicators, fetchedAt: new Date().toISOString() },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach World Bank Open Data API.';
      return { status: 502, data: { error: msg } };
    }
  }

  // Verified Global Multi-Domain Live Tracking Feed:
  // - Aircraft: ADSB.lol global hubs + publicly broadcast military/government ADS-B (optional ?lat=&lng=&dist= viewport scan)
  // - Vessels: Finnish Transport & Communications Agency Digitraffic Marine AIS + ship registry metadata
  // - Satellites: WhereTheISS (exact NORAD 25544) + NASA/NORAD TLE Keplerian propagation (tle.ivanstanojevic.me)
  // - Reference Chokepoints: Clearly labeled unclassified corridors (military submarine telemetry is classified worldwide)
  if (method === 'GET' && pathname === '/api/live/tracks') {
    const nowUnix = Math.floor(Date.now() / 1000);
    const qLat = query.lat !== undefined ? Number(query.lat) : NaN;
    const qLng = query.lng !== undefined ? Number(query.lng) : NaN;
    const qDist = query.dist !== undefined ? Math.min(250, Math.max(50, Number(query.dist) || 250)) : 250;
    const isViewportScan = Number.isFinite(qLat) && Number.isFinite(qLng) && Math.abs(qLat) <= 90 && Math.abs(qLng) <= 180;

    interface LiveTrackPoint {
      lat: number;
      lng: number;
      timestamp: string;
      label?: string;
    }

    interface LiveTrackRecord {
      id: string;
      callsign: string;
      type: 'flight' | 'satellite' | 'vessel' | 'submarine';
      lat: number;
      lng: number;
      heading: number;
      speedKnots: number;
      altitudeMeters: number;
      originCountry: string;
      organization?: string;
      registration?: string;
      aircraftOrVesselType?: string;
      destination?: string;
      imo?: string;
      mmsi?: string;
      squawk?: string;
      military?: boolean;
      routeLabel: string;
      etaUtc: string;
      lastContactUtc: string;
      source: string;
      verifiedLive: boolean;
      status: string;
      path: LiveTrackPoint[];
    }

    // Small 20-second in-memory cache for full global sweeps (respectful to open public feeds)
    const globalCacheKey = '__meridian_global_tracks_cache_v2__';
    const g = globalThis as unknown as Record<string, { ts: number; data: unknown } | undefined>;
    if (!isViewportScan && g[globalCacheKey] && Date.now() - g[globalCacheKey]!.ts < 20_000) {
      return { status: 200, data: g[globalCacheKey]!.data };
    }

    const AIRLINE_ORG: Record<string, string> = {
      DAL: 'Delta Air Lines',
      UAL: 'United Airlines',
      AAL: 'American Airlines',
      SWA: 'Southwest Airlines',
      JBU: 'JetBlue Airways',
      BAW: 'British Airways',
      RYR: 'Ryanair',
      EZY: 'easyJet',
      DLH: 'Lufthansa',
      AFR: 'Air France',
      KLM: 'KLM Royal Dutch',
      UAE: 'Emirates',
      QTR: 'Qatar Airways',
      ETD: 'Etihad Airways',
      SVA: 'Saudia',
      THY: 'Turkish Airlines',
      IGO: 'IndiGo',
      AIC: 'Air India',
      VTI: 'Vistara',
      SIA: 'Singapore Airlines',
      MAS: 'Malaysia Airlines',
      CPA: 'Cathay Pacific',
      ANA: 'All Nippon Airways',
      JAL: 'Japan Airlines',
      KAL: 'Korean Air',
      CCA: 'Air China',
      CSN: 'China Southern',
      QFA: 'Qantas',
      JST: 'Jetstar',
      TAM: 'LATAM Brasil',
      GLO: 'GOL Linhas Aéreas',
      SAA: 'South African Airways',
      ETH: 'Ethiopian Airlines',
      FDX: 'FedEx Express',
      UPS: 'UPS Airlines',
      CLX: 'Cargolux',
      QAF: 'Qatar Amiri Flight (Gov/Mil)',
      RCH: 'USAF Air Mobility Command (Mil)',
      RRR: 'Royal Air Force (Mil)',
      CNV: 'US Navy Transport (Mil)',
      GAF: 'German Air Force (Mil)',
      FAF: 'French Air Force (Mil)',
      MMF: 'NATO Multinational MRTT (Mil)',
      CFC: 'Royal Canadian Air Force (Mil)',
      ASY: 'Royal Australian Air Force (Mil)',
      IAM: 'Italian Air Force (Mil)',
      NATO: 'NATO AWACS / Command (Mil)',
    };

    const SHIP_TYPE_LABEL = (code: number): string => {
      if (code >= 80 && code <= 89) return 'Tanker';
      if (code >= 70 && code <= 79) return 'Cargo / Container';
      if (code >= 60 && code <= 69) return 'Passenger / Ferry';
      if (code >= 50 && code <= 59) return 'Special Craft / Tug / SAR';
      if (code === 35) return 'Military Ops (Public AIS)';
      if (code === 36 || code === 37) return 'Sailing / Pleasure';
      if (code === 30) return 'Fishing Vessel';
      if (code >= 40 && code <= 49) return 'High-Speed Craft';
      return 'Commercial Vessel';
    };

    const decodeOrgFromCallsign = (cs: string, isMil: boolean): string => {
      const prefix3 = cs.slice(0, 3).toUpperCase();
      if (AIRLINE_ORG[prefix3]) return AIRLINE_ORG[prefix3];
      const prefix4 = cs.slice(0, 4).toUpperCase();
      if (AIRLINE_ORG[prefix4]) return AIRLINE_ORG[prefix4];
      if (isMil) return 'Public Military / State Aircraft';
      return 'Civil Aviation Operator';
    };

    const projectForward = (
      lat: number,
      lng: number,
      headingDeg: number,
      speedKnots: number,
      baseUnix: number,
      minutesList: number[]
    ): LiveTrackPoint[] => {
      const R = 6371;
      const brng = (headingDeg * Math.PI) / 180;
      const lat1 = (lat * Math.PI) / 180;
      const lng1 = (lng * Math.PI) / 180;
      const pts: LiveTrackPoint[] = [
        { lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)), timestamp: new Date(baseUnix * 1000).toISOString(), label: 'Live Fix' },
      ];
      const speedKmh = Math.max(0, speedKnots * 1.852);
      if (speedKmh < 1) return pts;
      for (const mins of minutesList) {
        const distKm = (speedKmh * mins) / 60;
        const dR = distKm / R;
        const lat2 = Math.asin(
          Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng)
        );
        const lng2 =
          lng1 +
          Math.atan2(
            Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
            Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2)
          );
        pts.push({
          lat: Number(((lat2 * 180) / Math.PI).toFixed(4)),
          lng: Number((((((lng2 * 180) / Math.PI) + 540) % 360) - 180).toFixed(4)),
          timestamp: new Date((baseUnix + mins * 60) * 1000).toISOString(),
          label: mins >= 60 ? `+${Math.round(mins / 60)}h` : `+${mins}m`,
        });
      }
      return pts;
    };

    const tracks: LiveTrackRecord[] = [];
    const seenAircraft = new Set<string>();
    const feedStatus: Record<string, string> = {};
    const orgCounts = { flights: 0, militaryFlights: 0, vessels: 0, satellites: 0, referenceCorridors: 0 };

    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };

    // 1. Real Aircraft via ADSB.lol (global hubs + mil, or focused viewport scan)
    const adsbHubs: Array<{ label: string; url: string; cap: number }> = isViewportScan
      ? [
          {
            label: 'Viewport',
            url: `https://api.adsb.lol/v2/point/${qLat.toFixed(2)}/${qLng.toFixed(2)}/${qDist}`,
            cap: 140,
          },
        ]
      : [
          { label: 'Global Mil', url: 'https://api.adsb.lol/v2/mil', cap: 35 },
          { label: 'Europe', url: 'https://api.adsb.lol/v2/point/50.0/10.0/250', cap: 24 },
          { label: 'US East', url: 'https://api.adsb.lol/v2/point/40.7/-74.0/250', cap: 22 },
          { label: 'US West', url: 'https://api.adsb.lol/v2/point/34.0/-118.2/250', cap: 18 },
          { label: 'Middle East', url: 'https://api.adsb.lol/v2/point/25.2/55.3/250', cap: 18 },
          { label: 'South Asia', url: 'https://api.adsb.lol/v2/point/22.5/78.9/250', cap: 18 },
          { label: 'SE Asia', url: 'https://api.adsb.lol/v2/point/1.35/103.8/250', cap: 18 },
          { label: 'East Asia', url: 'https://api.adsb.lol/v2/point/35.6/139.7/250', cap: 20 },
          { label: 'Oceania', url: 'https://api.adsb.lol/v2/point/-33.8/151.2/250', cap: 14 },
          { label: 'South America', url: 'https://api.adsb.lol/v2/point/-23.5/-46.6/250', cap: 14 },
          { label: 'Africa', url: 'https://api.adsb.lol/v2/point/-26.2/28.0/250', cap: 14 },
        ];

    const orbitTimestamps = Array.from({ length: 13 }, (_, i) => nowUnix + i * 300).join(',');

    // Fire all upstream org feeds concurrently!
    const [adsbResults, aisLocRes, aisMetaRes, issNowRes, issPathRes, tleSatResults] =
      await Promise.all([
        Promise.allSettled(
          adsbHubs.map((hub) =>
            fetch(hub.url, { headers, signal: AbortSignal.timeout(5500) }).then((r) =>
              r.ok ? r.json() : null
            )
          )
        ),
        isViewportScan
          ? Promise.resolve({ status: 'skipped' as const })
          : fetch('https://meri.digitraffic.fi/api/ais/v1/locations', {
              headers,
              signal: AbortSignal.timeout(6000),
            }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        isViewportScan
          ? Promise.resolve({ status: 'skipped' as const })
          : fetch('https://meri.digitraffic.fi/api/ais/v1/vessels', {
              headers,
              signal: AbortSignal.timeout(6000),
            }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        fetch('https://api.wheretheiss.at/v1/satellites/25544', {
          headers,
          signal: AbortSignal.timeout(4500),
        }).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        fetch(
          `https://api.wheretheiss.at/v1/satellites/25544/positions?timestamps=${orbitTimestamps}&units=kilometers`,
          { headers, signal: AbortSignal.timeout(4500) }
        ).then(async (r) => (r.ok ? { status: 'ok' as const, json: await r.json() } : { status: 'err' as const })).catch(() => ({ status: 'err' as const })),
        Promise.allSettled(
          ['SENTINEL', 'LANDSAT', 'NOAA', 'TIANGONG', 'HUBBLE'].map((q) =>
            fetch(`https://tle.ivanstanojevic.me/api/tle/?search=${encodeURIComponent(q)}&page-size=5`, {
              headers,
              signal: AbortSignal.timeout(5000),
            }).then((r) => (r.ok ? r.json() : null))
          )
        ),
      ]);

    // Parse ADSB.lol Aircraft
    let liveHubSuccess = 0;
    adsbResults.forEach((res, hubIdx) => {
      if (res.status !== 'fulfilled' || !res.value) return;
      const body = res.value as {
        now?: number;
        ac?: Array<{
          hex?: string;
          flight?: string;
          r?: string;
          t?: string;
          desc?: string;
          lat?: number;
          lon?: number;
          alt_baro?: number | 'ground';
          alt_geom?: number;
          gs?: number;
          track?: number;
          squawk?: string;
          dbFlags?: number;
          seen_pos?: number;
        }>;
      };
      const acList = Array.isArray(body.ac) ? body.ac : [];
      if (acList.length > 0) liveHubSuccess += 1;

      const cap = adsbHubs[hubIdx].cap;
      let added = 0;
      for (const ac of acList) {
        if (added >= cap) break;
        if (typeof ac.lat !== 'number' || typeof ac.lon !== 'number') continue;
        if (ac.alt_baro === 'ground') continue;
        const hex = String(ac.hex || '').trim().toUpperCase();
        if (!hex || seenAircraft.has(hex)) continue;

        const callsign = String(ac.flight || ac.r || hex).trim() || hex;
        const isMil = Boolean((ac.dbFlags ?? 0) & 1) || adsbHubs[hubIdx].label === 'Global Mil';
        const altFt =
          typeof ac.alt_baro === 'number'
            ? ac.alt_baro
            : typeof ac.alt_geom === 'number'
              ? ac.alt_geom
              : 30000;
        const speedKt = typeof ac.gs === 'number' ? Math.round(ac.gs) : 0;
        if (speedKt < 45 && !isMil) continue; // skip parked / taxiing

        const heading = typeof ac.track === 'number' ? Math.round(((ac.track % 360) + 360) % 360) : 0;
        const seenUnix = Math.round(nowUnix - (typeof ac.seen_pos === 'number' ? ac.seen_pos : 0));
        const org = decodeOrgFromCallsign(callsign, isMil);

        seenAircraft.add(hex);
        added += 1;
        orgCounts.flights += 1;
        if (isMil) orgCounts.militaryFlights += 1;

        tracks.push({
          id: `flt-${hex}`,
          callsign,
          type: 'flight',
          lat: Number(ac.lat.toFixed(4)),
          lng: Number(ac.lon.toFixed(4)),
          heading,
          speedKnots: speedKt,
          altitudeMeters: Math.max(0, Math.round(altFt * 0.3048)),
          originCountry: adsbHubs[hubIdx].label,
          organization: org,
          registration: ac.r ? String(ac.r) : undefined,
          aircraftOrVesselType: ac.t ? String(ac.t) : ac.desc ? String(ac.desc) : undefined,
          squawk: ac.squawk ? String(ac.squawk) : undefined,
          military: isMil,
          routeLabel: `${isMil ? 'MIL/STATE' : 'CIVIL'} ADS-B · ${ac.t || 'Aircraft'} · FL${Math.round(altFt / 100)} (${adsbHubs[hubIdx].label})`,
          etaUtc: new Date((seenUnix + 3600) * 1000).toISOString(),
          lastContactUtc: new Date(seenUnix * 1000).toISOString(),
          source: 'ADSB.lol Open Network (Live)',
          verifiedLive: true,
          status: isMil ? 'Mil/Gov Live' : 'Airborne Live',
          path: projectForward(ac.lat, ac.lon, heading, speedKt, seenUnix, [15, 30, 45, 60]),
        });
      }
    });
    feedStatus.flights = liveHubSuccess > 0 ? `live (${orgCounts.flights} ac / ${liveHubSuccess} regions)` : 'unavailable';

    // Parse Digitraffic Marine AIS Vessels (joined with registry metadata)
    if (aisLocRes.status === 'ok') {
      try {
        const metaMap = new Map<
          number,
          { name?: string; imo?: number; callSign?: string; destination?: string; draught?: number; shipType?: number }
        >();
        if (aisMetaRes.status === 'ok' && Array.isArray(aisMetaRes.json)) {
          for (const m of aisMetaRes.json as Array<Record<string, unknown>>) {
            const mmsi = Number(m.mmsi);
            if (Number.isFinite(mmsi)) {
              metaMap.set(mmsi, {
                name: typeof m.name === 'string' ? m.name.trim() : undefined,
                imo: typeof m.imo === 'number' && m.imo > 0 ? m.imo : undefined,
                callSign: typeof m.callSign === 'string' ? m.callSign.trim() : undefined,
                destination: typeof m.destination === 'string' ? m.destination.trim() : undefined,
                draught: typeof m.draught === 'number' ? m.draught : undefined,
                shipType: typeof m.shipType === 'number' ? m.shipType : undefined,
              });
            }
          }
        }
        const features = Array.isArray((aisLocRes.json as { features?: unknown[] })?.features)
          ? ((aisLocRes.json as { features: Array<Record<string, unknown>> }).features)
          : [];

        // Prioritize moving named vessels with destination metadata
        const candidates = features
          .filter((f) => {
            const geom = f.geometry as { coordinates?: number[] } | undefined;
            const props = f.properties as { sog?: number } | undefined;
            return Array.isArray(geom?.coordinates) && geom!.coordinates!.length >= 2 && (props?.sog ?? 0) >= 2.0;
          })
          .sort((a, b) => {
            const ma = metaMap.get(Number(a.mmsi));
            const mb = metaMap.get(Number(b.mmsi));
            const sa = (ma?.name ? 2 : 0) + (ma?.destination ? 1 : 0);
            const sb = (mb?.name ? 2 : 0) + (mb?.destination ? 1 : 0);
            return sb - sa;
          })
          .slice(0, 75);

        for (const f of candidates) {
          const mmsi = Number(f.mmsi);
          const coords = (f.geometry as { coordinates: [number, number] }).coordinates;
          const props = f.properties as {
            sog?: number;
            cog?: number;
            heading?: number;
            timestampExternal?: number;
          };
          const lng = coords[0];
          const lat = coords[1];
          const sog = typeof props.sog === 'number' ? Number(props.sog.toFixed(1)) : 0;
          const heading =
            typeof props.heading === 'number' && props.heading < 360
              ? Math.round(props.heading)
              : typeof props.cog === 'number'
                ? Math.round(((props.cog % 360) + 360) % 360)
                : 0;
          const meta = metaMap.get(mmsi);
          const name = meta?.name || `MMSI ${mmsi}`;
          const vesselType = meta?.shipType ? SHIP_TYPE_LABEL(meta.shipType) : 'Commercial Vessel';
          const tsUnix = props.timestampExternal ? Math.round(props.timestampExternal / 1000) : nowUnix;
          const dest = meta?.destination || 'Baltic / North Sea Corridor';

          orgCounts.vessels += 1;
          tracks.push({
            id: `ves-${mmsi}`,
            callsign: name,
            type: 'vessel',
            lat: Number(lat.toFixed(4)),
            lng: Number(lng.toFixed(4)),
            heading,
            speedKnots: sog,
            altitudeMeters: 0,
            originCountry: 'Nordic / Baltic AIS',
            organization: 'Digitraffic Marine AIS (Fintraffic)',
            mmsi: String(mmsi),
            imo: meta?.imo ? String(meta.imo) : undefined,
            registration: meta?.callSign || undefined,
            aircraftOrVesselType: vesselType,
            destination: dest,
            routeLabel: `${vesselType}${meta?.destination ? ` → ${meta.destination}` : ''}${meta?.imo ? ` · IMO ${meta.imo}` : ''}`,
            etaUtc: new Date((tsUnix + 6 * 3600) * 1000).toISOString(),
            lastContactUtc: new Date(tsUnix * 1000).toISOString(),
            source: 'Fintraffic Digitraffic AIS (Live)',
            verifiedLive: true,
            status: 'Underway Live',
            path: projectForward(lat, lng, heading, sog, tsUnix, [30, 60, 120, 180]),
          });
        }
        feedStatus.vessels = `live (${orgCounts.vessels} AIS ships)`;
      } catch {
        feedStatus.vessels = 'parse_error';
      }
    } else if (aisLocRes.status === 'skipped') {
      feedStatus.vessels = 'viewport_mode';
    } else {
      feedStatus.vessels = 'unavailable';
    }

    // Parse Exact ISS (NORAD 25544)
    const seenSatIds = new Set<number>();
    if (issNowRes.status === 'ok' && issNowRes.json) {
      try {
        const iss = issNowRes.json as {
          latitude?: number;
          longitude?: number;
          altitude?: number;
          velocity?: number;
          visibility?: string;
          timestamp?: number;
        };
        let path: LiveTrackPoint[] = [];
        if (issPathRes.status === 'ok' && Array.isArray(issPathRes.json)) {
          path = (issPathRes.json as Array<{ latitude?: number; longitude?: number; timestamp?: number }>)
            .filter((p) => typeof p.latitude === 'number' && typeof p.longitude === 'number')
            .map((p, idx) => ({
              lat: Number((p.latitude as number).toFixed(4)),
              lng: Number((p.longitude as number).toFixed(4)),
              timestamp: new Date(((p.timestamp || nowUnix) as number) * 1000).toISOString(),
              label: idx === 0 ? 'Live Fix' : `+${idx * 5}m`,
            }));
        }
        if (typeof iss.latitude === 'number' && typeof iss.longitude === 'number') {
          let heading = 51;
          if (path.length >= 2) {
            const dLon = ((path[1].lng - path[0].lng) * Math.PI) / 180;
            const lat1 = (path[0].lat * Math.PI) / 180;
            const lat2 = (path[1].lat * Math.PI) / 180;
            const y = Math.sin(dLon) * Math.cos(lat2);
            const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
            heading = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
          }
          seenSatIds.add(25544);
          orgCounts.satellites += 1;
          tracks.push({
            id: 'sat-iss-25544',
            callsign: 'ISS (ZARYA · 25544)',
            type: 'satellite',
            lat: Number(iss.latitude.toFixed(4)),
            lng: Number(iss.longitude.toFixed(4)),
            heading,
            speedKnots: Math.round((iss.velocity || 27600) * 0.539957),
            altitudeMeters: Math.round((iss.altitude || 420) * 1000),
            originCountry: 'International (LEO)',
            organization: 'NASA / Roscosmos / ESA / JAXA / CSA',
            aircraftOrVesselType: 'Crewed Orbital Station',
            routeLabel: `LEO Orbit · ${iss.visibility || 'sunlit'} · 92.9 min period`,
            etaUtc: new Date((nowUnix + 5574) * 1000).toISOString(),
            lastContactUtc: new Date(((iss.timestamp || nowUnix) as number) * 1000).toISOString(),
            source: 'WhereTheISS / NORAD 25544 (Live)',
            verifiedLive: true,
            status: 'Live Orbital Lock',
            path,
          });
        }
      } catch {
        // continue to TLE sats
      }
    }

    // Parse NASA/NORAD TLE Satellites (Sentinel, Landsat, NOAA, Tiangong, Hubble)
    const inferSatAgency = (name: string): string => {
      const up = name.toUpperCase();
      if (up.includes('SENTINEL')) return 'ESA / Copernicus EU';
      if (up.includes('LANDSAT')) return 'NASA / USGS';
      if (up.includes('NOAA')) return 'NOAA (US)';
      if (up.includes('TIANGONG') || up.includes('CSS')) return 'CNSA (China)';
      if (up.includes('HUBBLE') || up.includes('HST')) return 'NASA / ESA';
      return 'NORAD Space Catalog';
    };

    for (const res of tleSatResults) {
      if (res.status !== 'fulfilled' || !res.value) continue;
      const members = Array.isArray((res.value as { member?: unknown[] }).member)
        ? ((res.value as { member: TleRecord[] }).member)
        : [];
      for (const m of members) {
        if (!m?.satelliteId || seenSatIds.has(m.satelliteId)) continue;
        if (orgCounts.satellites >= 22) break;
        const prop = computeOrbitalTrack(m, nowUnix, 300, 11);
        if (!prop) continue;
        seenSatIds.add(m.satelliteId);
        orgCounts.satellites += 1;
        const agency = inferSatAgency(m.name);
        tracks.push({
          id: `sat-${m.satelliteId}`,
          callsign: `${m.name.trim()} (${m.satelliteId})`,
          type: 'satellite',
          lat: prop.state.lat,
          lng: prop.state.lng,
          heading: prop.state.headingDeg,
          speedKnots: Math.round(prop.state.speedKmS * 1943.84),
          altitudeMeters: Math.round(prop.state.altitudeKm * 1000),
          originCountry: agency,
          organization: agency,
          aircraftOrVesselType: 'Earth Obs / Science Satellite',
          routeLabel: `Live TLE Propagated · ${prop.state.altitudeKm} km alt · ${prop.state.speedKmS} km/s`,
          etaUtc: new Date((nowUnix + 5400) * 1000).toISOString(),
          lastContactUtc: new Date(nowUnix * 1000).toISOString(),
          source: 'NASA/NORAD TLE (Live Propagated)',
          verifiedLive: true,
          status: 'Orbital Track Live',
          path: prop.path,
        });
      }
    }
    feedStatus.satellites =
      orgCounts.satellites > 0 ? `live (${orgCounts.satellites} satellites)` : 'unavailable';

    // Global Strategic Maritime Chokepoint & Unclassified Submarine Reference Corridors
    const refTime = new Date().toISOString();
    const refTracks: LiveTrackRecord[] = [
      {
        id: 'mar-ref-hormuz',
        callsign: 'CHOKPT · STRAIT OF HORMUZ',
        type: 'vessel',
        lat: 26.566,
        lng: 56.25,
        heading: 295,
        speedKnots: 14,
        altitudeMeters: 0,
        originCountry: 'Persian Gulf',
        organization: 'Reference Maritime Chokepoint (Unclassified)',
        aircraftOrVesselType: 'Energy Transit Lane',
        routeLabel: 'Fujairah -> Ras Tanura (~21% global oil transit lane)',
        etaUtc: new Date((nowUnix + 18 * 3600) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Chokepoint Model',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 25.12, lng: 56.36, timestamp: new Date((nowUnix - 3600 * 6) * 1000).toISOString(), label: 'Gulf of Oman' },
          { lat: 26.566, lng: 56.25, timestamp: refTime, label: 'Hormuz Narrow' },
          { lat: 26.64, lng: 50.16, timestamp: new Date((nowUnix + 18 * 3600) * 1000).toISOString(), label: 'Ras Tanura' },
        ],
      },
      {
        id: 'mar-ref-malacca',
        callsign: 'CHOKPT · STRAIT OF MALACCA',
        type: 'vessel',
        lat: 1.25,
        lng: 103.82,
        heading: 120,
        speedKnots: 15,
        altitudeMeters: 0,
        originCountry: 'Southeast Asia',
        organization: 'Reference Maritime Chokepoint (Unclassified)',
        aircraftOrVesselType: 'Container Trunk Route',
        routeLabel: 'Port Klang -> Singapore -> South China Sea',
        etaUtc: new Date((nowUnix + 12 * 3600) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Chokepoint Model',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 3.0, lng: 100.75, timestamp: new Date((nowUnix - 3600 * 10) * 1000).toISOString(), label: 'North Malacca' },
          { lat: 1.25, lng: 103.82, timestamp: refTime, label: 'Singapore Strait' },
          { lat: 2.8, lng: 105.5, timestamp: new Date((nowUnix + 12 * 3600) * 1000).toISOString(), label: 'South China Sea' },
        ],
      },
      {
        id: 'mar-ref-suez',
        callsign: 'CHOKPT · SUEZ / BAB EL-MANDEB',
        type: 'vessel',
        lat: 12.6,
        lng: 43.4,
        heading: 335,
        speedKnots: 13,
        altitudeMeters: 0,
        originCountry: 'Red Sea Corridor',
        organization: 'Reference Maritime Chokepoint (Unclassified)',
        aircraftOrVesselType: 'Red Sea Transit Corridor',
        routeLabel: 'Aden -> Bab el-Mandeb -> Suez Canal',
        etaUtc: new Date((nowUnix + 72 * 3600) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Unclassified Chokepoint Model',
        verifiedLive: false,
        status: 'Reference Lane',
        path: [
          { lat: 12.6, lng: 43.4, timestamp: refTime, label: 'Bab el-Mandeb' },
          { lat: 21.5, lng: 38.2, timestamp: new Date((nowUnix + 36 * 3600) * 1000).toISOString(), label: 'Central Red Sea' },
          { lat: 29.96, lng: 32.55, timestamp: new Date((nowUnix + 72 * 3600) * 1000).toISOString(), label: 'Port Suez' },
        ],
      },
      {
        id: 'sub-ref-giuk',
        callsign: 'SUB REF · GIUK GAP CORRIDOR',
        type: 'submarine',
        lat: 63.8,
        lng: -12.4,
        heading: 225,
        speedKnots: 12,
        altitudeMeters: -180,
        originCountry: 'North Atlantic',
        organization: 'Unclassified Reference Zone (Classified Real Ops)',
        aircraftOrVesselType: 'Subsurface Watch Zone',
        routeLabel: 'GIUK Gap Watch Corridor (Real military submarine positions are classified worldwide)',
        etaUtc: new Date((nowUnix + 36 * 3600) * 1000).toISOString(),
        lastContactUtc: refTime,
        source: 'Reference Zone Only (Not Live Sub Telemetry)',
        verifiedLive: false,
        status: 'Classified Domain',
        path: [
          { lat: 65.4, lng: -8.2, timestamp: new Date((nowUnix - 12 * 3600) * 1000).toISOString(), label: 'North Sector' },
          { lat: 63.8, lng: -12.4, timestamp: refTime, label: 'Mid Gap' },
          { lat: 60.2, lng: -18.5, timestamp: new Date((nowUnix + 36 * 3600) * 1000).toISOString(), label: 'Atlantic Gate' },
        ],
      },
    ];
    if (!isViewportScan) {
      tracks.push(...refTracks);
      orgCounts.referenceCorridors = refTracks.length;
    }

    const payload = {
      fetchedAt: new Date().toISOString(),
      viewportScan: isViewportScan,
      counts: orgCounts,
      feedStatus,
      note: 'Aircraft (ADSB.lol global civil + public military/state feeds), Vessels (Fintraffic Digitraffic Marine AIS registry), and Satellites (WhereTheISS NORAD 25544 + live NASA/NORAD TLE orbital propagation) are verified live feeds. Real-time military submarine locations and global commercial satellite-AIS beyond open regional authorities are restricted/classified.',
      tracks,
    };

    if (!isViewportScan) {
      g[globalCacheKey] = { ts: Date.now(), data: payload };
    }

    return { status: 200, data: payload };
  }

  // Live Global Hazards Overlay Feed: USGS M2.5+ Earthquakes + RainViewer Precipitation Radar
  if (method === 'GET' && pathname === '/api/live/hazards') {
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };
    const [eqRes, rvRes] = await Promise.allSettled([
      fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', {
        headers,
        signal: AbortSignal.timeout(5500),
      }).then((r) => (r.ok ? r.json() : null)),
      fetch('https://api.rainviewer.com/public/weather-maps.json', {
        headers,
        signal: AbortSignal.timeout(4500),
      }).then((r) => (r.ok ? r.json() : null)),
    ]);

    const earthquakes: Array<{
      id: string;
      title: string;
      mag: number;
      lat: number;
      lng: number;
      depthKm: number;
      timeUtc: string;
      url?: string;
    }> = [];

    if (eqRes.status === 'fulfilled' && eqRes.value) {
      const features = Array.isArray((eqRes.value as { features?: unknown[] }).features)
        ? ((eqRes.value as { features: Array<Record<string, unknown>> }).features)
        : [];
      for (const f of features.slice(0, 60)) {
        const geom = f.geometry as { coordinates?: number[] } | undefined;
        const props = f.properties as { title?: string; mag?: number; time?: number; url?: string } | undefined;
        if (!geom?.coordinates || geom.coordinates.length < 2) continue;
        earthquakes.push({
          id: String(f.id || Math.random()),
          title: String(props?.title || 'Seismic Event'),
          mag: Number(props?.mag ?? 0),
          lng: Number(geom.coordinates[0]),
          lat: Number(geom.coordinates[1]),
          depthKm: Number(geom.coordinates[2] ?? 0),
          timeUtc: new Date(Number(props?.time ?? Date.now())).toISOString(),
          url: typeof props?.url === 'string' ? props.url : undefined,
        });
      }
    }

    let radarTileTemplate: string | null = null;
    let radarTimeUtc: string | null = null;
    if (rvRes.status === 'fulfilled' && rvRes.value) {
      const rv = rvRes.value as {
        host?: string;
        radar?: { past?: Array<{ path?: string; time?: number }> };
      };
      const past = rv.radar?.past;
      const latest = Array.isArray(past) && past.length > 0 ? past[past.length - 1] : null;
      if (rv.host && latest?.path) {
        radarTileTemplate = `${rv.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`;
        radarTimeUtc = latest.time ? new Date(latest.time * 1000).toISOString() : null;
      }
    }

    return {
      status: 200,
      data: {
        fetchedAt: new Date().toISOString(),
        earthquakes,
        radarTileTemplate,
        radarTimeUtc,
      },
    };
  }

  // Live Aircraft Registry, Route & Airport Lookup (HexDB open aviation DB) + Vessel/Sat Metadata
  if (method === 'GET' && pathname === '/api/live/asset-details') {
    const rawHex = (query.hex || '').replace(/^flt-/i, '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    const rawCallsign = (query.callsign || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const assetType = (query.type || 'flight').toLowerCase() as 'flight' | 'vessel' | 'satellite' | 'submarine';
    const headers = { 'User-Agent': 'MeridianDesk/2.0 (OSINT Workbench)' };

    const crewPrivacyNotice =
      assetType === 'vessel'
        ? 'Individual captain/master and crew names are not publicly broadcast over AIS for maritime privacy and security. Typical bridge/engine crew roles and operator home-port context are available via the Operator & Port Brief.'
        : assetType === 'satellite'
          ? 'Uncrewed orbital platform (except crewed stations such as ISS / Tiangong, whose official expedition rosters are published separately by NASA/ESA/CNSA).'
          : 'Individual pilot, co-pilot, and cabin crew names are not publicly broadcast over ADS-B for aviation privacy and security. Real airframe registration, owner, route airports, and operator hangar/hub base details are shown below.';

    interface AirportInfo {
      icao: string;
      iata?: string;
      name: string;
      countryCode?: string;
      regionName?: string;
      lat?: number;
      lng?: number;
    }

    const fetchAirport = async (icao: string): Promise<AirportInfo | undefined> => {
      if (!icao || icao.length < 3) return undefined;
      try {
        const r = await fetch(`https://hexdb.io/api/v1/airport/icao/${encodeURIComponent(icao)}`, {
          headers,
          signal: AbortSignal.timeout(4500),
        });
        if (!r.ok) return { icao, name: icao };
        const a = (await r.json()) as {
          icao?: string;
          iata?: string;
          airport?: string;
          country_code?: string;
          region_name?: string;
          latitude?: number;
          longitude?: number;
        };
        return {
          icao: a.icao || icao,
          iata: a.iata || undefined,
          name: a.airport || icao,
          countryCode: a.country_code || undefined,
          regionName: a.region_name || undefined,
          lat: typeof a.latitude === 'number' ? a.latitude : undefined,
          lng: typeof a.longitude === 'number' ? a.longitude : undefined,
        };
      } catch {
        return { icao, name: icao };
      }
    };

    if (assetType === 'flight' && (rawHex || rawCallsign)) {
      const [acRes, rtRes] = await Promise.allSettled([
        rawHex
          ? fetch(`https://hexdb.io/api/v1/aircraft/${encodeURIComponent(rawHex)}`, {
              headers,
              signal: AbortSignal.timeout(5000),
            }).then((r) => (r.ok ? r.json() : null))
          : Promise.resolve(null),
        rawCallsign && rawCallsign.length >= 3
          ? fetch(`https://hexdb.io/api/v1/route/icao/${encodeURIComponent(rawCallsign)}`, {
              headers,
              signal: AbortSignal.timeout(5000),
            }).then((r) => (r.ok ? r.json() : null))
          : Promise.resolve(null),
      ]);

      const ac = (acRes.status === 'fulfilled' ? acRes.value : null) as {
        ModeS?: string;
        Registration?: string;
        Manufacturer?: string;
        ICAOTypeCode?: string;
        Type?: string;
        RegisteredOwners?: string;
        OperatorFlagCode?: string;
      } | null;

      const rt = (rtRes.status === 'fulfilled' ? rtRes.value : null) as {
        flight?: string;
        route?: string;
      } | null;

      let origin: AirportInfo | undefined;
      let destination: AirportInfo | undefined;
      if (rt?.route && typeof rt.route === 'string') {
        const parts = rt.route.trim().toUpperCase().split('-').filter(Boolean);
        if (parts.length >= 2) {
          const [o, d] = await Promise.all([fetchAirport(parts[0]), fetchAirport(parts[parts.length - 1])]);
          origin = o;
          destination = d;
        }
      }

      return {
        status: 200,
        data: {
          id: query.id || `flt-${rawHex || rawCallsign}`,
          callsign: rawCallsign || rawHex,
          type: 'flight',
          registry: {
            modeS: ac?.ModeS || rawHex || undefined,
            registration: ac?.Registration || (query.reg || undefined),
            manufacturer: ac?.Manufacturer || undefined,
            model: ac?.Type || undefined,
            icaoType: ac?.ICAOTypeCode || undefined,
            registeredOwner: ac?.RegisteredOwners || (query.org || undefined),
            operatorFlagCode: ac?.OperatorFlagCode || undefined,
            source: ac ? 'HexDB Open Aircraft Registry (Live)' : 'ADSB.lol Transponder Feed',
          },
          route: {
            raw: rt?.route || undefined,
            origin,
            destination,
            destinationLabel: destination
              ? `${destination.name}${destination.iata ? ` (${destination.iata})` : ''}`
              : undefined,
            source: rt?.route ? 'HexDB Flight Route DB (Live)' : 'No filed route in public HexDB',
          },
          crewPrivacyNotice,
          fetchedAt: new Date().toISOString(),
        },
      };
    }

    return {
      status: 200,
      data: {
        id: query.id || rawCallsign || 'asset',
        callsign: rawCallsign || query.callsign || 'Unknown',
        type: assetType,
        registry: {
          registration: query.reg || undefined,
          mmsi: query.mmsi || undefined,
          imo: query.imo || undefined,
          shipType: query.shipType || undefined,
          registeredOwner: query.org || undefined,
          source:
            assetType === 'vessel'
              ? 'Fintraffic Digitraffic AIS Registry (Live)'
              : 'NASA/NORAD Orbital Catalog',
        },
        route: {
          destinationLabel: query.dest || undefined,
          source: assetType === 'vessel' ? 'AIS Broadcast Destination' : 'Orbital Ephemeris',
        },
        crewPrivacyNotice,
        fetchedAt: new Date().toISOString(),
      },
    };
  }

  // AI Natural-Language Country / Depart / Landing Telemetry Search & Autofill
  if (method === 'POST' && pathname === '/api/ai/telemetry-search') {
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 400) : '';
    if (!prompt || prompt.length < 2) {
      return {
        status: 400,
        data: { error: 'Enter a country, airport, departure/landing route, or tracking query.' },
      };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an aviation, maritime, and geospatial telemetry search parser. Convert the user query into structured live map filters and real-world decimal coordinates for the target country, airport, or maritime hub so the live tracking scanner can pan there. Use empty strings for fields not implied by the query. Never fabricate imaginary airports.',
      `User telemetry search query: "${prompt}"
Extract:
- country (country name if mentioned or implied, e.g. "India", "United Kingdom", "United States")
- departure (departure airport ICAO/IATA, city, or port if mentioned, e.g. "DEL", "JFK", "LHR", "Rotterdam")
- landing (landing/destination airport ICAO/IATA, city, or port if mentioned, e.g. "DXB", "CDG", "Helsinki")
- keyword (airline/callsign/vessel/satellite keyword if mentioned, e.g. "QTR", "SENTINEL", "tanker")
- domain (strictly one of: "ALL", "FLT", "MIL", "SEA", "SAT", "REF")
- scanLat and scanLng (real decimal coordinates of the primary country/airport/port to scan live ADS-B traffic around; use 0 and 0 only if truly global/orbital)
- scanLabel (short label of the scan area, e.g. "London Heathrow (EGLL)" or "India")
- rationale (1 short sentence explaining the autofill)`,
      {
        type: 'object',
        properties: {
          country: { type: 'string' },
          departure: { type: 'string' },
          landing: { type: 'string' },
          keyword: { type: 'string' },
          domain: { type: 'string', enum: ['ALL', 'FLT', 'MIL', 'SEA', 'SAT', 'REF'] },
          scanLat: { type: 'number' },
          scanLng: { type: 'number' },
          scanLabel: { type: 'string' },
          rationale: { type: 'string' },
        },
        required: ['country', 'departure', 'landing', 'keyword', 'domain', 'scanLat', 'scanLng', 'scanLabel', 'rationale'],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ...result.data, generatedAt: new Date().toISOString() },
    };
  }

  // AI Operator, Standard Crew Roles & Hangar / Home-Base Intelligence Dossier
  // STRICT PRIVACY RULE: Never invent personal pilot, captain, or crew member names!
  if (method === 'POST' && pathname === '/api/ai/asset-dossier') {
    const callsign = typeof body.callsign === 'string' ? body.callsign.trim().slice(0, 80) : '';
    const type = typeof body.type === 'string' ? body.type.trim().slice(0, 40) : 'Airborne';
    const organization = typeof body.organization === 'string' ? body.organization.trim().slice(0, 140) : '';
    const registration = typeof body.registration === 'string' ? body.registration.trim().slice(0, 40) : '';
    const aircraftOrVesselType =
      typeof body.aircraftOrVesselType === 'string' ? body.aircraftOrVesselType.trim().slice(0, 120) : '';
    const originLabel = typeof body.originLabel === 'string' ? body.originLabel.trim().slice(0, 140) : '';
    const destinationLabel = typeof body.destinationLabel === 'string' ? body.destinationLabel.trim().slice(0, 140) : '';
    const country = typeof body.country === 'string' ? body.country.trim().slice(0, 100) : '';
    const mmsi = typeof body.mmsi === 'string' ? body.mmsi.trim().slice(0, 30) : '';
    const imo = typeof body.imo === 'string' ? body.imo.trim().slice(0, 30) : '';
    const squawk = typeof body.squawk === 'string' ? body.squawk.trim().slice(0, 16) : '';
    const military = Boolean(body.military);

    if (!callsign) {
      return { status: 400, data: { error: 'Select a live target with a valid callsign or identifier.' } };
    }

    const result = await runStructuredAi(
      apiKey,
      'You are an open-source aviation and maritime intelligence analyst. Produce factual operator, standard crew-complement role structure, and known main operating base / hangar / home-port context. CRITICAL PRIVACY RULE: NEVER invent, guess, or fabricate individual pilot, co-pilot, captain, or crew member names. Explicitly state that personal crew identities are not broadcast via ADS-B or AIS.',
      `Target Asset:
- Callsign / Name: ${callsign}
- Domain Type: ${type}${military ? ' (Public Military / State)' : ''}
- Operator / Organization: ${organization || 'Unknown'}
- Registration / Tail: ${registration || 'N/A'}
- Model / Vessel Class: ${aircraftOrVesselType || 'N/A'}
- Region / Flag Context: ${country || 'Global'}
- Origin: ${originLabel || 'Unknown'}
- Destination: ${destinationLabel || 'Unknown'}
- MMSI: ${mmsi || 'N/A'} | IMO: ${imo || 'N/A'} | Squawk: ${squawk || 'N/A'}

Return concise, accurate open-source context:
1. crewStatus: Explicitly state that individual pilot/captain names are not publicly broadcast via ADS-B/AIS, and summarize who operates this class of craft in general terms.
2. typicalCrewRoles: 3-5 standard operating roles & typical complement (e.g., "Captain (PIC) — Left seat", "First Officer (SIC)", "Master", "Chief Engineer").
3. homeBaseHangar: The operator's real known primary hub airport / main operating base / hangar complex (or military wing/base if public, or home port / flag registry for vessels). Be honest if unverified for private registrations.
4. maintenanceHub: Known MRO / hangar / shipyard maintenance center if widely documented for this operator, otherwise "Not publicly verified for this tail/hull".
5. operatorOverview: 2 crisp sentences on the airline, military command, shipping line, or space agency.
6. aircraftOrVesselSpecs: Typical range, cruise speed, capacity/tonnage class, and mission profile.
7. typicalRoutes: Typical corridors or theaters operated by this carrier/class.
8. dataTransparency: 1 short sentence distinguishing verified transponder/registry fields from general open-source operator context.`,
      {
        type: 'object',
        properties: {
          crewStatus: { type: 'string' },
          typicalCrewRoles: { type: 'array', items: { type: 'string' } },
          homeBaseHangar: { type: 'string' },
          maintenanceHub: { type: 'string' },
          operatorOverview: { type: 'string' },
          aircraftOrVesselSpecs: { type: 'string' },
          typicalRoutes: { type: 'string' },
          dataTransparency: { type: 'string' },
        },
        required: [
          'crewStatus',
          'typicalCrewRoles',
          'homeBaseHangar',
          'maintenanceHub',
          'operatorOverview',
          'aircraftOrVesselSpecs',
          'typicalRoutes',
          'dataTransparency',
        ],
      }
    );

    if (!result.ok) {
      return { status: result.status, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ...result.data, generatedAt: new Date().toISOString() },
    };
  }

  // Automated Daily Email & SMS Alert Status (never leaks secret keys)
  if (method === 'GET' && pathname === '/api/alerts/status') {
    return {
      status: 200,
      data: getAlertStatus(),
    };
  }

  // Manual trigger: Send current or freshly fused daily Intel digest via Email/SMS
  if (method === 'POST' && pathname === '/api/alerts/test') {
    const targetDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : new Date().toISOString().slice(0, 10);

    let dispatch =
      body.dispatch && typeof body.dispatch === 'object' && !Array.isArray(body.dispatch)
        ? (body.dispatch as AlertDispatchPayload)
        : null;

    if (!dispatch || !dispatch.headline) {
      const generated = await handleApiRequest({
        method: 'POST',
        pathname: '/api/ai/daily-intel-dispatch',
        query: {},
        body: { date: targetDate, automated: false },
        apiKey,
      });
      if (generated.status !== 200 || !generated.data || typeof generated.data !== 'object') {
        return {
          status: generated.status >= 400 ? generated.status : 500,
          data: {
            error:
              (generated.data as { error?: string } | null)?.error ||
              'Failed to generate daily Intel digest before sending alert.',
            status: getAlertStatus(),
          },
        };
      }
      dispatch = generated.data as AlertDispatchPayload;
    }

    const delivery = await sendDailyIntelAlerts({ dispatch, automated: false });
    return {
      status: 200,
      data: {
        delivery,
        status: getAlertStatus(),
      },
    };
  }

  // External scheduler webhook (e.g. Cloud Scheduler / cron-job.org) for scale-to-zero hosts
  if (method === 'POST' && pathname === '/api/alerts/cron') {
    const cfg = getAlertProviderConfig();
    const expectedSecret = (process.env.CRON_SECRET || '').trim();
    if (cfg.cronProtected && expectedSecret) {
      const rawAuth = input.headers?.authorization ?? input.headers?.Authorization;
      const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth || '';
      const rawCustom = input.headers?.['x-cron-secret'];
      const customHeader = Array.isArray(rawCustom) ? rawCustom[0] : rawCustom || '';
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (bearerToken !== expectedSecret && customHeader.trim() !== expectedSecret) {
        return { status: 401, data: { error: 'Unauthorized cron trigger.' } };
      }
    }

    const targetDate = new Date().toISOString().slice(0, 10);
    const generated = await handleApiRequest({
      method: 'POST',
      pathname: '/api/ai/daily-intel-dispatch',
      query: {},
      body: { date: targetDate, automated: true },
      apiKey,
    });
    if (generated.status !== 200 || !generated.data || typeof generated.data !== 'object') {
      return {
        status: generated.status >= 400 ? generated.status : 500,
        data: {
          error:
            (generated.data as { error?: string } | null)?.error ||
            'Automated daily Intel dispatch failed.',
          status: getAlertStatus(),
        },
      };
    }

    const delivery = await sendDailyIntelAlerts({
      dispatch: generated.data as AlertDispatchPayload,
      automated: true,
    });
    return {
      status: 200,
      data: {
        date: targetDate,
        delivery,
        status: getAlertStatus(),
      },
    };
  }

  // Multi-user WebRTC room presence & signaling endpoints (real-time room relay + polling fallback)
  if (method === 'GET' && pathname === '/api/rtc/room') {
    const roomId = input.query.roomId || '';
    const peerId = input.query.peerId || '';
    const sinceMs = Number(input.query.since || 0) || 0;
    return {
      status: 200,
      data: getRoomSnapshot(roomId, peerId, sinceMs),
    };
  }

  if (method === 'POST' && (pathname === '/api/rtc/join' || pathname === '/api/rtc/state')) {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
    if (!peerId) {
      return { status: 400, data: { error: 'peerId is required.' } };
    }
    const callType =
      body.callType === 'voice' || body.callType === 'listen' ? body.callType : 'video';
    const joined = upsertRoomPeer(roomId, {
      peerId,
      displayName: typeof body.displayName === 'string' ? body.displayName : 'Desk Agent',
      uid: typeof body.uid === 'string' ? body.uid : undefined,
      inCall: Boolean(body.inCall),
      callType,
      micEnabled: body.micEnabled !== false,
      camEnabled: body.camEnabled !== false,
      screenSharing: Boolean(body.screenSharing),
    });
    return {
      status: 200,
      data: joined,
    };
  }

  if (method === 'POST' && pathname === '/api/rtc/leave') {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
    if (!peerId) {
      return { status: 400, data: { error: 'peerId is required.' } };
    }
    return {
      status: 200,
      data: removeRoomPeer(roomId, peerId),
    };
  }

  if (method === 'POST' && pathname === '/api/rtc/signal') {
    const roomId = typeof body.roomId === 'string' ? body.roomId : '';
    const fromPeerId = typeof body.fromPeerId === 'string' ? body.fromPeerId.trim() : '';
    const type = body.type as RtcSignalRecord['type'];
    const result = relayRoomSignal(roomId, {
      signalId: typeof body.signalId === 'string' ? body.signalId : '',
      fromPeerId,
      toPeerId: typeof body.toPeerId === 'string' ? body.toPeerId : undefined,
      type,
      sdp:
        body.sdp && typeof body.sdp === 'object' && !Array.isArray(body.sdp)
          ? (body.sdp as RtcSignalRecord['sdp'])
          : undefined,
      candidates: Array.isArray(body.candidates)
        ? (body.candidates as RtcSignalRecord['candidates'])
        : undefined,
    });
    if (!result.ok) {
      return { status: 400, data: { error: result.error } };
    }
    return {
      status: 200,
      data: { ok: true, signal: result.record },
    };
  }

  return {
    status: 404,
    data: { error: `API endpoint not found: ${method} ${pathname}` },
  };
}
