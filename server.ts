import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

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

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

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
  app.get('/api/health', (_req, res) => {
    const supabaseUrl = resolveServerSupabaseUrl();
    const hasAnon = Boolean(process.env.VITE_SUPABASE_ANON_KEY);
    res.json({
      ok: true,
      supabaseConfigured: Boolean(supabaseUrl && hasAnon),
      masterEnvConfigured: Boolean(process.env.MASTER_ADMIN_EMAIL),
      masterDirectLoginConfigured: Boolean(
        process.env.MASTER_ADMIN_EMAIL && process.env.MASTER_ADMIN_PASSWORD
      ),
      timestamp: new Date().toISOString(),
    });
  });

  // Server-side Master Account login (using MASTER_ADMIN_EMAIL + MASTER_ADMIN_PASSWORD in Secrets)
  app.post('/api/auth/master-login', (req, res) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    const masterEmail = (process.env.MASTER_ADMIN_EMAIL || '').trim();
    const masterPassword = process.env.MASTER_ADMIN_PASSWORD || '';

    if (!masterEmail || !masterPassword) {
      res.status(200).json({ matched: false, configured: false });
      return;
    }

    const emailMatch = safeEqualString(identifier.toLowerCase(), masterEmail.toLowerCase());
    const passwordMatch = safeEqualString(password, masterPassword);

    if (emailMatch && passwordMatch) {
      res.json({
        matched: true,
        configured: true,
        masterUser: {
          email: masterEmail,
          name: 'Master SuperAdmin',
          role: 'SuperAdmin',
        },
      });
      return;
    }

    if (emailMatch && !passwordMatch) {
      res.status(401).json({ matched: false, configured: true, error: 'Password Akun Master salah.' });
      return;
    }

    res.status(200).json({ matched: false, configured: true });
  });

  // Verify whether an authenticated Supabase JWT belongs to MASTER_ADMIN_EMAIL
  app.post('/api/auth/check-master', async (req, res) => {
    try {
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const masterEmail = (process.env.MASTER_ADMIN_EMAIL || '').trim();
      const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
      const anonKey = process.env.VITE_SUPABASE_ANON_KEY || '';

      if (!token || !masterEmail || !supabaseUrl || (!serviceKey && !anonKey)) {
        res.json({ isMaster: false });
        return;
      }

      const supabaseClient = createClient(supabaseUrl, serviceKey || anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await supabaseClient.auth.getUser(token);
      if (error || !data.user?.email) {
        res.json({ isMaster: false });
        return;
      }

      const isMaster = safeEqualString(
        data.user.email.toLowerCase(),
        masterEmail.toLowerCase()
      );
      res.json({ isMaster });
    } catch {
      res.json({ isMaster: false });
    }
  });

  // Server-side NIP or Email lookup to resolve Auth email securely without exposing full employee directory
  app.post('/api/auth/lookup-nip', async (req, res) => {
    try {
      const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      if (!identifier || identifier.length > 120) {
        res.status(400).json({ error: 'NIP atau Email tidak valid.' });
        return;
      }

      const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
      const anonKey = process.env.VITE_SUPABASE_ANON_KEY || '';

      if (!supabaseUrl || (!serviceKey && !anonKey)) {
        res.status(200).json({ mode: 'demo', email: null });
        return;
      }

      const supabaseAdmin = createClient(supabaseUrl, serviceKey || anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const isEmail = identifier.includes('@');
      const query = supabaseAdmin
        .from('employees')
        .select('*')
        .limit(1);

      const { data, error } = isEmail
        ? await query.ilike('email', identifier)
        : await query.eq('nip', identifier);

      if (error) {
        res.status(500).json({ error: 'Gagal mencari data karyawan di Supabase.' });
        return;
      }

      const employee = data && data.length > 0 ? data[0] : null;
      if (!employee) {
        res.status(404).json({ error: 'NIP atau Email tidak ditemukan.' });
        return;
      }

      res.json({
        mode: 'supabase',
        email: employee.email,
        nip: employee.nip,
        is_active: employee.is_active !== false,
      });
    } catch {
      res.status(500).json({ error: 'Terjadi kesalahan pada server autentikasi.' });
    }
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
