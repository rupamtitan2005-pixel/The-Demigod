import { handleApiRequest, PERMISSIONS_POLICY_HEADER } from '../../server/apiRoutes';

interface CloudflarePagesContext {
  request: Request;
  env: {
    GEMINI_API_KEY?: string;
    [key: string]: unknown;
  };
}

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Permissions-Policy': PERMISSIONS_POLICY_HEADER,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  const query: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });

  let body: Record<string, unknown> = {};
  if (method !== 'GET' && method !== 'HEAD') {
    try {
      const parsed = (await request.json()) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
  }

  const result = await handleApiRequest({
    method,
    pathname: url.pathname,
    query,
    body,
    apiKey: typeof env.GEMINI_API_KEY === 'string' ? env.GEMINI_API_KEY : undefined,
  });

  return new Response(JSON.stringify(result.data), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Permissions-Policy': PERMISSIONS_POLICY_HEADER,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
