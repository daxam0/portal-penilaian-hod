import express from 'express';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;

function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '1mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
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
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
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
