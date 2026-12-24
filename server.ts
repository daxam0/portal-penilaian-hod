import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  handleCheckMaster,
  handleHealth,
  handleLookupNip,
  handleMarkPasswordChanged,
  handleMasterLogin,
  handleSyncAllEmployees,
  handleSyncEmployee,
} from './api/_lib/authCore.js';
import {
  applyFrameHeaders,
  handlePortalAuth,
  handlePortalLogout,
  handlePortalSession,
} from './api/_lib/portalAuthCore.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

let cachedDistSupabaseUrl: string | null = null;

function resolveServerSupabaseUrl(): string {
  const fromEnv = (
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  if (cachedDistSupabaseUrl !== null) return cachedDistSupabaseUrl;

  const distDir = path.resolve(__dirname, 'dist');
  try {
    const cfgPath = path.join(distDir, 'supabase-public-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        supabaseUrl?: string;
      };
      if (parsed.supabaseUrl) {
        cachedDistSupabaseUrl = parsed.supabaseUrl.trim().replace(/\/+$/, '');
        return cachedDistSupabaseUrl;
      }
    }
    const assetsDir = path.join(distDir, 'assets');
    if (fs.existsSync(assetsDir)) {
      for (const file of fs.readdirSync(assetsDir)) {
        if (!file.endsWith('.js')) continue;
        const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
        const matches = content.matchAll(/https:\/\/[a-z0-9-]+\.supabase\.co/g);
        for (const m of matches) {
          if (
            m[0] &&
            !m[0].includes('xyzcompany.supabase.co') &&
            !m[0].includes('example.supabase.co')
          ) {
            cachedDistSupabaseUrl = m[0];
            return cachedDistSupabaseUrl;
          }
        }
      }
    }
  } catch {
    // ignore filesystem fallback errors
  }
  cachedDistSupabaseUrl = '';
  return '';
}


async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  // Send CSP frame-ancestors from PORTAL_ORIGIN in production/Vercel and never emit X-Frame-Options.
  // In local/dev preview (NODE_ENV !== 'production' && !VERCEL), skip frame-ancestors on HTML pages
  // so the embedded preview iframe is not blocked by a production PORTAL_ORIGIN secret.
  app.use((_req, res, next) => {
    res.removeHeader('X-Frame-Options');
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
      applyFrameHeaders(res);
    }
    next();
  });

  // Portal SSO entry point (application/x-www-form-urlencoded, CSRF-exempt, POST only).
  app.all(
    ['/auth/portal', '/api/auth/portal'],
    express.urlencoded({ extended: false, limit: '64kb' }),
    async (req, res) => {
      await handlePortalAuth(req, res, undefined, resolveServerSupabaseUrl());
    }
  );

  // Same-origin Supabase proxy fallback when client browsers cannot reach *.supabase.co directly
  app.use(
    '/api/supabase',
    express.raw({ type: '*/*', limit: '5mb' }),
    async (req, res) => {
      const supabaseUrl = resolveServerSupabaseUrl();
      if (!supabaseUrl) {
        res.status(503).json({ message: 'Supabase URL belum dikonfigurasi di server.' });
        return;
      }

      const targetUrl = `${supabaseUrl}${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
      const forwardHeaders: Record<string, string> = {};
      const allowedHeaders = [
        'apikey',
        'authorization',
        'content-type',
        'accept',
        'prefer',
        'range',
        'x-client-info',
        'x-supabase-api-version',
        'accept-profile',
        'content-profile',
      ];
      for (const h of allowedHeaders) {
        const val = req.headers[h];
        if (typeof val === 'string' && val) {
          forwardHeaders[h] = val;
        } else if (Array.isArray(val) && val.length > 0) {
          forwardHeaders[h] = val.join(', ');
        }
      }

      try {
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        const rawBody =
          hasBody && Buffer.isBuffer(req.body) && req.body.length > 0
            ? req.body
            : undefined;

        const upstream = await fetch(targetUrl, {
          method: req.method,
          headers: forwardHeaders,
          body: rawBody ? new Uint8Array(rawBody) : undefined,
        });

        res.status(upstream.status);
        const forwardRespHeaders = [
          'content-type',
          'content-range',
          'x-total-count',
          'preference-applied',
          'content-profile',
        ];
        for (const h of forwardRespHeaders) {
          const val = upstream.headers.get(h);
          if (val) res.setHeader(h, val);
        }
        res.setHeader('Cache-Control', 'no-store');

        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
      } catch (err) {
        res.status(502).json({
          message:
            err instanceof Error
              ? err.message
              : 'Gagal menghubungi server Supabase dari proxy.',
        });
      }
    }
  );

  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (req, res) => {
    handleHealth(req, res, resolveServerSupabaseUrl());
  });

  // Server-side Master Account login (using MASTER_ADMIN_EMAIL + MASTER_ADMIN_PASSWORD in Secrets)
  app.post('/api/auth/master-login', (req, res) => {
    handleMasterLogin(req, res);
  });

  // Verify whether an authenticated Supabase JWT belongs to MASTER_ADMIN_EMAIL
  app.post('/api/auth/check-master', async (req, res) => {
    await handleCheckMaster(req, res, resolveServerSupabaseUrl());
  });

  // Server-side NIP or Email lookup to resolve Auth email securely without exposing full employee directory
  app.post('/api/auth/lookup-nip', async (req, res) => {
    await handleLookupNip(req, res, resolveServerSupabaseUrl());
  });

  // Create/update/reset-default/toggle-active a single employee's Supabase Auth account
  app.post('/api/auth/sync-employee', async (req, res) => {
    await handleSyncEmployee(req, res, resolveServerSupabaseUrl());
  });

  // Bulk sync for 400++ legacy employees (SuperAdmin only)
  app.post('/api/auth/sync-all-employees', async (req, res) => {
    await handleSyncAllEmployees(req, res, resolveServerSupabaseUrl());
  });

  // Self-service marker called after employee updates their own password via supabase.auth.updateUser
  app.post('/api/auth/mark-password-changed', async (req, res) => {
    await handleMarkPasswordChanged(req, res, resolveServerSupabaseUrl());
  });

  // Portal SSO session hydration & 2-hour sliding idle heartbeat
  app.all('/api/auth/portal-session', async (req, res) => {
    await handlePortalSession(req, res, undefined, resolveServerSupabaseUrl());
  });

  // Portal SSO logout
  app.all('/api/auth/portal-logout', async (req, res) => {
    await handlePortalLogout(req, res, undefined, resolveServerSupabaseUrl());
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint tidak ditemukan.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    // Neutralize any stale browser-cached /@vite-plugin-pwa/pwa-entry-point-loaded or dev-sw.js
    // from earlier sessions so disabled HMR never throws TypeError/SendBeforeConnectError.
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`export default function registerDevSW() {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) reg.unregister();
    }).catch(() => {});
  }
}
`);
    });

    app.get(['/dev-sw.js', '/sw.js', '/registerSW.js'], (req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      if (req.path === '/registerSW.js') {
        res.send('');
        return;
      }
      res.send(`self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .then(() => self.registration.unregister())
  );
});
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Penilaian HOD server listening on http://localhost:${PORT}`);
  });
}

startServer();
