import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
let cachedAudioClient: GoogleGenAI | null = null;
function getAudioGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedAudioClient) {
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  app.use((_req: Request, res: Response, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(self "https://meet.jit.si"), microphone=(self "https://meet.jit.si"), display-capture=(self "https://meet.jit.si"), autoplay=(self "https://meet.jit.si"), clipboard-write=(self "https://meet.jit.si")'
    );
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, geminiConfigured: Boolean(getGeminiClient()) });
  });

  interface LiveArticle {
    title: string;
    url: string;
    source: string;
    publishedAt: string;
    description: string;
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

  // Live OSINT News & Briefing Sweep backed by real live news RSS feeds + fast Gemini synthesis
  app.post('/api/intel/news', async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const region = typeof req.body?.region === 'string' ? req.body.region.trim() : '';
    const focus = typeof req.body?.focus === 'string' ? req.body.focus.trim() : 'general';

    if (!query || query.length < 3) {
      res.status(400).json({ error: 'Please enter a topic or search query of at least 3 characters.' });
      return;
    }
    if (query.length > 300) {
      res.status(400).json({ error: 'Query must be under 300 characters.' });
      return;
    }

    try {
      const combinedQuery = [query, region && region.toLowerCase() !== 'global' ? region : '']
        .filter(Boolean)
        .join(' ')
        .trim();

      let articles = await fetchLiveNewsArticles(combinedQuery);
      if (articles.length === 0 && combinedQuery !== query) {
        articles = await fetchLiveNewsArticles(query);
      }

      if (articles.length === 0) {
        res.status(404).json({
          error: 'No live news articles were found for this query. Try broader keywords.',
        });
        return;
      }

      const sources = articles.map((a) => ({
        url: a.url,
        title: a.source ? `${a.title} (${a.source})` : a.title,
      }));

      const digestLines = articles.map((a, i) => {
        const dateLabel = a.publishedAt
          ? (() => {
              const d = new Date(a.publishedAt);
              return Number.isNaN(d.getTime()) ? a.publishedAt : d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
            })()
          : 'Recent';
        const descPart = a.description && !a.description.includes(a.title) ? ` — ${a.description}` : '';
        return `${i + 1}. [${dateLabel}] ${a.title} (${a.source})${descPart}`;
      });

      const ai = getGeminiClient();
      let summary = '';
      let notice: string | undefined;

      if (ai) {
        try {
          const synthesisPrompt = [
            `Topic: "${query}"`,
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

      res.json({
        query,
        region,
        focus,
        summary,
        sources,
        notice,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch live news feeds.';
      res.status(502).json({ error: msg });
    }
  });

  // Structured Field Note / Multi-Source Synthesis
  app.post('/api/intel/brief', async (req: Request, res: Response) => {
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const caseContext = typeof req.body?.caseContext === 'string' ? req.body.caseContext.trim() : '';

    if (!notes || notes.length < 20) {
      res.status(400).json({ error: 'Provide at least 20 characters of field notes or source text to analyze.' });
      return;
    }
    if (notes.length > 15000) {
      res.status(400).json({ error: 'Input notes must be under 15,000 characters.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Note synthesis requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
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
      res.json({
        analysis: parsed,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Workspace-Grounded AI Research Assistant
  app.post('/api/intel/ask', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const documentsContext =
      typeof req.body?.documentsContext === 'string' ? req.body.documentsContext.trim() : '';

    if (!question || question.length < 5) {
      res.status(400).json({ error: 'Please enter a research question of at least 5 characters.' });
      return;
    }
    if (question.length > 1000) {
      res.status(400).json({ error: 'Question must be under 1,000 characters.' });
      return;
    }
    if (documentsContext.length > 24000) {
      res.status(400).json({ error: 'Workspace context exceeded limit.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'The AI Research Assistant requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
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

      res.json({
        answer: interaction.output_text || 'No response generated from the supplied records.',
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Helper to run structured JSON interactions cleanly with strict schemas
  async function runStructuredAi<T extends Record<string, unknown> = Record<string, unknown>>(
    systemInstruction: string,
    prompt: string,
    schema: Record<string, unknown>
  ): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
    const ai = getGeminiClient();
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

  // AI Scenario & Forecast Generator
  app.post('/api/ai/scenario', async (req: Request, res: Response) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const countryName =
      typeof req.body?.countryName === 'string' ? req.body.countryName.trim() : 'Global';
    const countryContext =
      typeof req.body?.countryContext === 'string' ? req.body.countryContext.trim().slice(0, 8000) : '';
    const horizon =
      typeof req.body?.horizon === 'string' ? req.body.horizon.trim().slice(0, 80) : '6–12 Months';
    const existingAssumptions =
      typeof req.body?.existingAssumptions === 'string'
        ? req.body.existingAssumptions.trim().slice(0, 2000)
        : '';

    if (topic.length < 5) {
      res.status(400).json({ error: 'Enter a scenario topic or forecast question (at least 5 characters).' });
      return;
    }
    if (topic.length > 600) {
      res.status(400).json({ error: 'Topic must be under 600 characters.' });
      return;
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // AI What-If Simulation & Assumption Stress-Test
  app.post('/api/ai/simulate', async (req: Request, res: Response) => {
    const scenario = req.body?.scenario;
    const shockPrompt = typeof req.body?.shockPrompt === 'string' ? req.body.shockPrompt.trim() : '';
    const countryContext =
      typeof req.body?.countryContext === 'string' ? req.body.countryContext.trim().slice(0, 6000) : '';

    if (!scenario || typeof scenario.title !== 'string') {
      res.status(400).json({ error: 'Valid scenario details are required to run a simulation.' });
      return;
    }
    if (shockPrompt.length < 5) {
      res.status(400).json({ error: 'Describe a shock, variable change, or stress event (at least 5 characters).' });
      return;
    }
    if (shockPrompt.length > 600) {
      res.status(400).json({ error: 'Simulation shock prompt must be under 600 characters.' });
      return;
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
      `Scenario: ${scenario.title} (Horizon: ${scenario.horizon || '6–12 Months'})`,
      `Existing Confidence: ${scenario.confidence || 'Moderate'}`,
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // AI Assumptions, Competing Explanations & Evidence Critique
  app.post('/api/ai/assumptions', async (req: Request, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
    const facts = typeof req.body?.facts === 'string' ? req.body.facts.trim().slice(0, 6000) : '';
    const existingAssumptions =
      typeof req.body?.existingAssumptions === 'string'
        ? req.body.existingAssumptions.trim().slice(0, 3000)
        : '';
    const countryContext =
      typeof req.body?.countryContext === 'string' ? req.body.countryContext.trim().slice(0, 3000) : '';

    if (facts.length < 15 && existingAssumptions.length < 15 && title.length < 5) {
      res.status(400).json({
        error: 'Provide facts, assumptions, or a descriptive title (at least 15 characters) to analyze.',
      });
      return;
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // AI SWOT, PESTLE, and Risk & Dependency Matrix Generator
  app.post('/api/ai/matrix', async (req: Request, res: Response) => {
    const mode = req.body?.mode;
    const countryName =
      typeof req.body?.countryName === 'string' ? req.body.countryName.trim().slice(0, 100) : '';
    const countryContext =
      typeof req.body?.countryContext === 'string' ? req.body.countryContext.trim().slice(0, 10000) : '';

    if (mode !== 'swot' && mode !== 'pestle' && mode !== 'risk') {
      res.status(400).json({ error: 'Mode must be swot, pestle, or risk.' });
      return;
    }
    if (!countryName) {
      res.status(400).json({ error: 'Select a target country.' });
      return;
    }

    if (mode === 'swot') {
      const result = await runStructuredAi(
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
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ mode, data: result.data, generatedAt: new Date().toISOString() });
      return;
    }

    if (mode === 'pestle') {
      const result = await runStructuredAi(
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
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ mode, data: result.data, generatedAt: new Date().toISOString() });
      return;
    }

    const result = await runStructuredAi(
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ mode, data: result.data, generatedAt: new Date().toISOString() });
  });

  // AI Executive Brief & Forecast for Report Studio
  app.post('/api/ai/executive-brief', async (req: Request, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : 'Intelligence Report';
    const sectionsText =
      typeof req.body?.sectionsText === 'string' ? req.body.sectionsText.trim().slice(0, 18000) : '';

    if (sectionsText.length < 40) {
      res.status(400).json({ error: 'Not enough report content to generate an executive brief.' });
      return;
    }

    const result = await runStructuredAi(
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // Live Multi-Language Translation Endpoint (text, captions, dossiers, reports)
  app.post('/api/ai/translate', async (req: Request, res: Response) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const targetLanguage =
      typeof req.body?.targetLanguage === 'string' ? req.body.targetLanguage.trim().slice(0, 60) : '';
    const sourceLanguage =
      typeof req.body?.sourceLanguage === 'string' ? req.body.sourceLanguage.trim().slice(0, 60) : 'Auto';

    if (!text) {
      res.status(400).json({ error: 'Provide text to translate.' });
      return;
    }
    if (text.length > 16000) {
      res.status(400).json({ error: 'Translation text must be under 16,000 characters.' });
      return;
    }
    if (!targetLanguage) {
      res.status(400).json({ error: 'Select a target language.' });
      return;
    }

    const result = await runStructuredAi(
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ...result.data,
      targetLanguage,
      generatedAt: new Date().toISOString(),
    });
  });

  // Reliable Cross-Browser Voice Input Transcription (gemini-3.5-transcribe on v1beta)
  app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'audio/webm';
    const languageHint =
      typeof req.body?.languageHint === 'string' ? req.body.languageHint.trim().slice(0, 60) : '';

    if (!audioBase64 || audioBase64.length < 32) {
      res.status(400).json({ error: 'No audio recording was captured. Speak closer to the mic and try again.' });
      return;
    }
    if (audioBase64.length > 10_000_000) {
      res.status(400).json({ error: 'Audio recording is too large. Keep clips under 3 minutes.' });
      return;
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

    const audioAi = getAudioGeminiClient();
    if (!audioAi) {
      res.status(503).json({
        error: 'Voice transcription requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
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
      res.json({
        transcript,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // One-Click Automatic AI Data Entry (Cases, Countries, Research, Timeline, Source Debriefs)
  app.post('/api/ai/autofill', async (req: Request, res: Response) => {
    const kind = typeof req.body?.kind === 'string' ? req.body.kind.trim() : '';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 800) : '';
    const context =
      typeof req.body?.context === 'string' ? req.body.context.trim().slice(0, 400) : '';

    if (!prompt || prompt.length < 2) {
      res.status(400).json({ error: 'Provide a short topic, country name, or note to auto-fill.' });
      return;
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
      res.status(400).json({ error: 'Unsupported auto-fill entry type.' });
      return;
    }

    const result = await runStructuredAi(spec.sys, spec.user, spec.schema);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      kind,
      fields: result.data,
      generatedAt: new Date().toISOString(),
    });
  });

  // AI ACH Diagnosticity & Matrix Scoring Assistant
  app.post('/api/ai/ach-assist', async (req: Request, res: Response) => {
    const mode = req.body?.mode === 'evaluate_cells' ? 'evaluate_cells' : 'suggest_rows';
    const question =
      typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 600) : '';
    const workspaceContext =
      typeof req.body?.workspaceContext === 'string'
        ? req.body.workspaceContext.trim().slice(0, 6000)
        : '';
    const hypotheses = Array.isArray(req.body?.hypotheses)
      ? (req.body.hypotheses as Array<{ id?: string; code?: string; label?: string }>)
          .slice(0, 8)
          .map((h, i) => ({
            id: String(h.id ?? ''),
            code: String(h.code ?? `H${i + 1}`),
            label: String(h.label ?? '').slice(0, 240),
          }))
      : [];
    const existingRows = Array.isArray(req.body?.existingRows)
      ? (
          req.body.existingRows as Array<{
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
      res.status(400).json({ error: 'ACH question and at least 2 hypotheses are required.' });
      return;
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
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ mode, ...result.data, generatedAt: new Date().toISOString() });
      return;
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ mode, ...result.data, generatedAt: new Date().toISOString() });
  });

  // AI Red-Team Devil's Advocate & Assumption Challenge Generator
  app.post('/api/ai/redteam-critique', async (req: Request, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 300) : '';
    const conclusion =
      typeof req.body?.conclusion === 'string' ? req.body.conclusion.trim().slice(0, 2000) : '';
    const confidence =
      typeof req.body?.confidence === 'string' ? req.body.confidence.trim() : 'Moderate';
    const probabilityPct = Number(req.body?.probabilityPct ?? 60);
    const supportingSummary =
      typeof req.body?.supportingSummary === 'string'
        ? req.body.supportingSummary.trim().slice(0, 4000)
        : '';
    const contradictorySummary =
      typeof req.body?.contradictorySummary === 'string'
        ? req.body.contradictorySummary.trim().slice(0, 4000)
        : '';
    const assumptions = Array.isArray(req.body?.assumptions)
      ? (req.body.assumptions as string[]).slice(0, 12)
      : [];
    const disconfirmingIndicators = Array.isArray(req.body?.disconfirmingIndicators)
      ? (req.body.disconfirmingIndicators as string[]).slice(0, 12)
      : [];

    if (!title || !conclusion) {
      res.status(400).json({ error: 'Provide an analytical conclusion headline and judgment first.' });
      return;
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // Meridian AI Directorate — 8 Specialized Evidence-Linked Analyst Workflows
  app.post('/api/ai/directorate', async (req: Request, res: Response) => {
    const roleId = typeof req.body?.roleId === 'string' ? req.body.roleId.trim() : '';
    const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 1200) : '';
    const scopeLabel = typeof req.body?.scopeLabel === 'string' ? req.body.scopeLabel.trim().slice(0, 140) : 'Full Workspace';
    const evidenceContext =
      typeof req.body?.evidenceContext === 'string' ? req.body.evidenceContext.trim().slice(0, 22000) : '';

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
      res.status(400).json({ error: 'Select one of the 8 valid directorate workflows.' });
      return;
    }
    if (question.length < 5) {
      res.status(400).json({ error: 'Enter a focused task or question (at least 5 characters).' });
      return;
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

    const result = await runStructuredAi(spec.sys, prompt, {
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
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      roleId,
      roleLabel: spec.label,
      scopeLabel,
      ...result.data,
      generatedAt: new Date().toISOString(),
    });
  });

  // Advanced Research & Document Intelligence — Ingestion, OCR, Table & Entity Extraction
  app.post('/api/ai/ingest-document', async (req: Request, res: Response) => {
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 180) : 'Uploaded Document';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'text/plain';
    const textContent = typeof req.body?.textContent === 'string' ? req.body.textContent.trim().slice(0, 20000) : '';
    const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';

    if (!textContent && !fileBase64) {
      res.status(400).json({ error: 'Provide document text or an uploaded file to analyze.' });
      return;
    }
    if (fileBase64.length > 10_000_000) {
      res.status(400).json({ error: 'Uploaded file is too large. Please keep files under 7 MB.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Document intelligence requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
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
      res.json({ extracted: parsed, fileName, generatedAt: new Date().toISOString() });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Semantic Library Search returning ranked cited passages (not just a single summary)
  app.post('/api/ai/semantic-search', async (req: Request, res: Response) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 500) : '';
    const documents = Array.isArray(req.body?.documents) ? req.body.documents.slice(0, 40) : [];

    if (query.length < 4) {
      res.status(400).json({ error: 'Enter a search query of at least 4 characters.' });
      return;
    }
    if (documents.length === 0) {
      res.json({ hits: [], overview: 'No documents in the library to search.' });
      return;
    }

    const digest = documents
      .map((d: Record<string, unknown>, idx: number) =>
        `[${idx + 1}] id=${String(d.id || '')} | title=${String(d.title || '')} | class=${String(d.evidenceClass || '')} | text=${String(d.text || '').slice(0, 550)}`
      )
      .join('\n');

    const result = await runStructuredAi(
      'You are a precision semantic retrieval engine for an intelligence research archive. Rank the most relevant documents and quote exact supporting passages from the provided text. Never fabricate document IDs or quotes.',
      `Query: "${query}"\n\nLibrary Documents:\n${digest}\n\nReturn up to 8 ranked hits referencing only exact id and title values above, each with a concise supporting passage and why it matches.`,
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
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ...result.data, generatedAt: new Date().toISOString() });
  });

  // Live Public Data Service: World Bank Open Data Indicators
  app.get('/api/live/country', async (req: Request, res: Response) => {
    const rawIso = typeof req.query?.iso === 'string' ? req.query.iso.trim().toUpperCase() : '';
    if (!/^[A-Z]{2,3}$/.test(rawIso)) {
      res.status(400).json({ error: 'Provide a valid 2- or 3-letter ISO country code.' });
      return;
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
        res.status(404).json({ error: `No live World Bank indicators found for ISO code ${rawIso}.` });
        return;
      }
      res.json({ iso: rawIso, indicators, fetchedAt: new Date().toISOString() });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach World Bank Open Data API.';
      res.status(502).json({ error: msg });
    }
  });

  if (!isProd) {
    // Prevent Vite's middleware dev server from attempting HMR WebSockets through the reverse proxy.
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Serve a no-WebSocket client stub so Vite middleware mode never opens a failing HMR socket.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
let lastInsertedStyle;
export class ErrorOverlay extends (globalThis.HTMLElement || class {}) {}
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, '.');
    const publicDir = fs.existsSync(path.join(distPath, 'index.html'))
      ? distPath
      : path.resolve(__dirname, 'dist');
    app.use(express.static(publicDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Desk server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
