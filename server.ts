import express, { Request, Response } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { handleApiRequest, PERMISSIONS_POLICY_HEADER } from './server/apiRoutes';
import {
  startDailyIntelScheduler,
  type AlertDispatchPayload,
} from './server/dailyIntelCron';
import { attachRoomSseSubscriber } from './server/rtcSignaling';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function normalizeQuery(rawQuery: Request['query']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawQuery)) {
    if (typeof v === 'string') {
      out[k] = v;
    } else if (Array.isArray(v) && typeof v[0] === 'string') {
      out[k] = v[0];
    }
  }
  return out;
}

function resolveProductionPublicDir(): string {
  const nestedDist = path.resolve(__dirname, 'dist');
  if (fs.existsSync(path.join(nestedDist, 'index.html'))) {
    return nestedDist;
  }
  if (path.basename(__dirname) === 'dist' && fs.existsSync(path.join(__dirname, 'index.html'))) {
    return __dirname;
  }
  return nestedDist;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));
  app.use(express.text({ type: 'text/plain', limit: '256kb' }));
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY_HEADER);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/rtc/stream', (req: Request, res: Response) => {
    const q = normalizeQuery(req.query);
    const roomId = q.roomId || 'MeridianDesk-Command-Briefing';
    const peerId = (q.peerId || '').trim();
    if (!peerId) {
      res.status(400).json({ error: 'peerId query parameter is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const detach = attachRoomSseSubscriber(
      roomId,
      {
        peerId,
        displayName: q.displayName || 'Desk Agent',
        uid: q.uid || undefined,
        inCall: q.inCall === '1' || q.inCall === 'true',
        callType: q.callType === 'voice' ? 'voice' : q.callType === 'listen' ? 'listen' : 'video',
        micEnabled: q.micEnabled !== '0' && q.micEnabled !== 'false',
        camEnabled: q.camEnabled !== '0' && q.camEnabled !== 'false',
        screenSharing: q.screenSharing === '1' || q.screenSharing === 'true',
      },
      sendEvent
    );

    const heartbeat = setInterval(() => {
      if (res.writableEnded) return;
      res.write(`: keepalive ${Date.now()}\n\n`);
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      detach();
    });
  });

  app.all('/api/*', async (req: Request, res: Response) => {
    let parsedBody: Record<string, unknown> = {};
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
      parsedBody = req.body as Record<string, unknown>;
    } else if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
      try {
        const obj = JSON.parse(req.body);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedBody = obj as Record<string, unknown>;
        }
      } catch {
        parsedBody = {};
      }
    }

    const result = await handleApiRequest({
      method: req.method,
      pathname: req.path,
      query: normalizeQuery(req.query),
      body: parsedBody,
      headers: req.headers,
      apiKey: process.env.GEMINI_API_KEY,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.data);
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
    const publicDir = resolveProductionPublicDir();
    app.use(
      express.static(publicDir, {
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base.startsWith('workbox-') ||
            base === 'manifest.webmanifest' ||
            base === 'index.html'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Desk server running at http://localhost:${PORT}`);
    startDailyIntelScheduler({
      runDispatch: async (date) => {
        const result = await handleApiRequest({
          method: 'POST',
          pathname: '/api/ai/daily-intel-dispatch',
          query: {},
          body: { date, automated: true },
          apiKey: process.env.GEMINI_API_KEY,
        });
        if (result.status !== 200 || !result.data || typeof result.data !== 'object') {
          return null;
        }
        return result.data as AlertDispatchPayload;
      },
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
