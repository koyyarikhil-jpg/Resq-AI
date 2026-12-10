import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiRouter } from './server/routes.ts';
import { initWebSocketServer } from './server/ws.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env['PORT'] ?? 3000);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Baseline iframe-compatible security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    next();
  });

  // Strict origin-checked CORS (never wildcard with credentials/Authorization)
  const configuredOrigin = process.env['APP_URL']?.trim().replace(/\/$/, '');
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const normalized = origin.replace(/\/$/, '');
      const isLocalDev =
        process.env['NODE_ENV'] !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized);
      const matchesHost = normalized === `${req.protocol}://${req.get('host')}`;
      const matchesAppUrl = Boolean(configuredOrigin && normalized === configuredOrigin);

      if (isLocalDev || matchesHost || matchesAppUrl) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Mount API routes
  app.use('/api', createApiRouter());

  const httpServer = createServer(app);
  initWebSocketServer(httpServer);

  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Centralized error boundary so unhandled errors never leak stack traces
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error('Unhandled Express error:', err);
      if (res.headersSent) return;
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      res.status(status).json({
        error: status === 413 ? 'Request payload exceeds size limit' : 'Internal server error',
      });
    },
  );

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`RESQ AI Command server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
