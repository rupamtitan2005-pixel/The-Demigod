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
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, geminiConfigured: Boolean(getGeminiClient()) });
  });

  // Live OSINT News & Briefing Sweep grounded with Google Search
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

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Live news search requires a configured GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const prompt = [
        `Conduct a factual open-source intelligence (OSINT) news briefing on: "${query}".`,
        region ? `Geographic focus: ${region}.` : '',
        focus && focus !== 'general' ? `Analytical lens: ${focus}.` : '',
        'Structure the briefing concisely with: (1) Current Situation Overview, (2) Verified Recent Developments with dates, (3) Key Actors or Locations mentioned, and (4) Information Gaps to verify next.',
        'Maintain a strictly neutral, objective, factual tone. Do not invent events or dates.',
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction:
          'You are an objective open-source research analyst producing concise factual intelligence briefings strictly grounded in web search results.',
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const sources: Array<{ url: string; title: string }> = [];
      const seenUrls = new Set<string>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                  seenUrls.add(ann.url);
                  sources.push({
                    url: ann.url,
                    title: ann.title || ann.url,
                  });
                }
              }
            }
          }
        }
      }

      res.json({
        query,
        region,
        focus,
        summary: interaction.output_text || 'No grounded summary returned for this query.',
        sources,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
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
        model: 'gemini-helium',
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
        model: 'gemini-helium',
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

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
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
