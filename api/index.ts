import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApiRequest, PERMISSIONS_POLICY_HEADER } from '../server/apiRoutes';

type VercelLikeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type VercelLikeResponse = ServerResponse & {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
};

export function resolveVercelApiTarget(
  rawUrl: string | undefined,
  rawQuery?: Record<string, string | string[] | undefined>
): { pathname: string; query: Record<string, string> } {
  const parsedUrl = new URL(rawUrl || '/api/health', 'http://localhost');
  const query: Record<string, string> = {};
  parsedUrl.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  if (rawQuery) {
    for (const [key, value] of Object.entries(rawQuery)) {
      if (typeof value === 'string') {
        query[key] = value;
      } else if (Array.isArray(value) && typeof value[0] === 'string') {
        query[key] = value[0];
      }
    }
  }

  let pathname = parsedUrl.pathname;
  const rewrittenPath = query.__path;
  if (typeof rewrittenPath === 'string') {
    const cleanSuffix = rewrittenPath.replace(/^\/+/, '');
    pathname = cleanSuffix ? `/api/${cleanSuffix}` : '/api/health';
    delete query.__path;
  }

  return { pathname, query };
}

async function readJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse): Promise<void> {
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY_HEADER);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const { pathname, query } = resolveVercelApiTarget(req.url, req.query);
  const body = method === 'GET' || method === 'HEAD' ? {} : await readJsonBody(req);

  const result = await handleApiRequest({
    method,
    pathname,
    query,
    body,
    apiKey: process.env.GEMINI_API_KEY,
  });

  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const reply = res.status(result.status);
    if (typeof reply.json === 'function') {
      reply.json(result.data);
      return;
    }
  }

  res.statusCode = result.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(result.data));
}
