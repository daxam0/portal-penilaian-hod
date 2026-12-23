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
      serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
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

  // Helper utilities for server-side Supabase Auth administration
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const AUTH_BAN_DURATION = '876000h'; // ~100 years while employee is inactive

  type AdminSupabaseClient = ReturnType<typeof createClient<any>>;

  function getSupabaseAdmin(): AdminSupabaseClient | null {
    const supabaseUrl = resolveServerSupabaseUrl();
    const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (!supabaseUrl || !serviceKey) return null;
    return createClient<any>(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  function formatBirthDateToPassword(birthDate: unknown): string {
    const clean = typeof birthDate === 'string' ? birthDate.trim().slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return '';
    return clean.replace(/-/g, '');
  }

  function normalizeRoleServer(raw: unknown): 'SuperAdmin' | 'Admin' | 'SuperUser' | 'User' {
    const v = String(raw ?? '').trim().toLowerCase();
    if (v === 'superadmin' || v === 'super admin' || v === 'super_admin') return 'SuperAdmin';
    if (v === 'admin') return 'Admin';
    if (v === 'superuser' || v === 'super user' || v === 'super_user' || v === 'store manager') {
      return 'SuperUser';
    }
    return 'User';
  }

  async function verifyCaller(
    req: express.Request,
    supabaseAdmin: AdminSupabaseClient
  ) {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return { ok: false as const, status: 401, error: 'Sesi login tidak ditemukan. Silakan login ulang.' };
    }

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user?.email) {
      return { ok: false as const, status: 401, error: 'Token sesi Supabase tidak valid atau kedaluwarsa.' };
    }

    const user = data.user;
    const email = (user.email || '').trim().toLowerCase();
    const masterEmail = (process.env.MASTER_ADMIN_EMAIL || '').trim().toLowerCase();
    const isEnvMaster = Boolean(masterEmail && safeEqualString(email, masterEmail));
    const appMeta = (user.app_metadata || {}) as Record<string, unknown>;
    const isMetaMaster = Boolean(
      appMeta.is_master || normalizeRoleServer(appMeta.role) === 'SuperAdmin'
    );

    const { data: empRows } = await supabaseAdmin
      .from('employees')
      .select('nip, email, user_role, is_active')
      .ilike('email', email)
      .is('deleted_at', null)
      .limit(1);

    const empRow = empRows && empRows.length > 0 ? (empRows[0] as Record<string, unknown>) : null;
    if (empRow && empRow.is_active === false && !isEnvMaster) {
      return { ok: false as const, status: 403, error: 'Akun karyawan Anda berstatus non-aktif.' };
    }

    const role: 'SuperAdmin' | 'Admin' | 'SuperUser' | 'User' =
      isEnvMaster || isMetaMaster
        ? 'SuperAdmin'
        : empRow
          ? normalizeRoleServer(empRow.user_role)
          : normalizeRoleServer(appMeta.role);

    return {
      ok: true as const,
      user,
      email,
      role,
      empNip: empRow ? String(empRow.nip || '') : '',
    };
  }

  async function listAllAuthUsersMap(supabaseAdmin: AdminSupabaseClient) {
    const byEmail = new Map<string, { id: string; email: string; user_metadata?: Record<string, unknown>; banned_until?: string | null }>();
    const byId = new Map<string, { id: string; email: string; user_metadata?: Record<string, unknown>; banned_until?: string | null }>();
    for (let page = 1; page <= 10; page += 1) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 1000,
      });
      if (error || !data?.users) break;
      for (const u of data.users) {
        const entry = {
          id: u.id,
          email: (u.email || '').trim().toLowerCase(),
          user_metadata: (u.user_metadata || {}) as Record<string, unknown>,
          banned_until: (u as { banned_until?: string | null }).banned_until ?? null,
        };
        if (entry.email) byEmail.set(entry.email, entry);
        byId.set(entry.id, entry);
      }
      if (data.users.length < 1000) break;
    }
    return { byEmail, byId };
  }

  async function updateEmployeeAuthMetaSafe(
    supabaseAdmin: AdminSupabaseClient,
    nip: string,
    patch: {
      auth_user_id?: string | null;
      is_default_password?: boolean;
      password_updated_at?: string | null;
    }
  ): Promise<{ ok: boolean; warning?: string }> {
    const cleanPatch: Record<string, unknown> = {};
    if (patch.auth_user_id !== undefined) cleanPatch.auth_user_id = patch.auth_user_id;
    if (patch.is_default_password !== undefined) cleanPatch.is_default_password = patch.is_default_password;
    if (patch.password_updated_at !== undefined) cleanPatch.password_updated_at = patch.password_updated_at;
    if (Object.keys(cleanPatch).length === 0) return { ok: true };

    const { error } = await supabaseAdmin
      .from('employees')
      .update(cleanPatch)
      .eq('nip', nip);

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      const code = String((error as { code?: string }).code || '');
      if (
        code === '42703' ||
        code === 'PGRST204' ||
        msg.includes('auth_user_id') ||
        msg.includes('is_default_password') ||
        msg.includes('password_updated_at')
      ) {
        return {
          ok: true,
          warning:
            'Kolom status Auth belum ada di tabel employees. Jalankan ulang SQL migrasi terbaru di Konfigurasi Sistem → Hak Akses & Supabase.',
        };
      }
      return { ok: false, warning: error.message };
    }
    return { ok: true };
  }

  // Create/update/reset-default/toggle-active a single employee's Supabase Auth account
  // NOTE: Never modifies birth_date (TTL)!
  app.post('/api/auth/sync-employee', async (req, res) => {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      if (!supabaseAdmin) {
        res.status(503).json({
          ok: false,
          error:
            'SUPABASE_SERVICE_ROLE_KEY atau VITE_SUPABASE_URL belum tersedia di server.',
        });
        return;
      }

      const caller = await verifyCaller(req, supabaseAdmin);
      if (!caller.ok) {
        res.status(caller.status).json({ ok: false, error: caller.error });
        return;
      }
      if (caller.role !== 'SuperAdmin' && caller.role !== 'Admin') {
        res.status(403).json({
          ok: false,
          error: 'Hanya SuperAdmin atau Admin yang dapat menyinkronkan akun Auth karyawan.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const nip = typeof body.nip === 'string' ? body.nip.trim() : '';
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const previousEmail =
        typeof body.previousEmail === 'string' ? body.previousEmail.trim().toLowerCase() : '';
      const authUserIdHint =
        typeof body.authUserId === 'string' ? body.authUserId.trim() : '';
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      const birthDate = typeof body.birthDate === 'string' ? body.birthDate.trim() : '';
      const explicitPassword = typeof body.password === 'string' ? body.password.trim() : '';
      const isActive = body.isActive !== false;
      const mode =
        body.mode === 'create' ||
        body.mode === 'update' ||
        body.mode === 'reset-default' ||
        body.mode === 'toggle-active'
          ? body.mode
          : 'update';

      if (!nip || nip.length > 60) {
        res.status(400).json({ ok: false, error: 'NIP karyawan tidak valid.' });
        return;
      }
      if (!EMAIL_REGEX.test(email) || email.length > 150) {
        res.status(400).json({ ok: false, error: 'Email karyawan tidak valid untuk Supabase Auth.' });
        return;
      }
      if (explicitPassword && (explicitPassword.length < 6 || explicitPassword.length > 128)) {
        res.status(400).json({ ok: false, error: 'Password minimal 6 karakter dan maksimal 128 karakter.' });
        return;
      }

      // Check target employee's role so Admin cannot alter SuperAdmin Auth accounts
      const { data: targetRows } = await supabaseAdmin
        .from('employees')
        .select('user_role, birth_date')
        .eq('nip', nip)
        .limit(1);
      const targetRow =
        targetRows && targetRows.length > 0
          ? (targetRows[0] as Record<string, unknown>)
          : null;
      if (
        caller.role === 'Admin' &&
        targetRow &&
        normalizeRoleServer(targetRow.user_role) === 'SuperAdmin'
      ) {
        res.status(403).json({
          ok: false,
          error: 'Admin tidak diizinkan mengubah akun Auth milik SuperAdmin.',
        });
        return;
      }

      const defaultPassword = formatBirthDateToPassword(
        birthDate || targetRow?.birth_date
      );
      const { byEmail, byId } = await listAllAuthUsersMap(supabaseAdmin);

      let existingAuth =
        (authUserIdHint ? byId.get(authUserIdHint) : undefined) ||
        (previousEmail ? byEmail.get(previousEmail) : undefined) ||
        byEmail.get(email);

      let action = 'unchanged';
      let isDefaultPassword: boolean | undefined;
      let passwordUpdatedAt: string | null | undefined;
      const nowIso = new Date().toISOString();

      if (!existingAuth) {
        const initialPassword =
          explicitPassword ||
          (mode === 'reset-default' ? defaultPassword : defaultPassword);

        if (!initialPassword || initialPassword.length < 6) {
          res.status(400).json({
            ok: false,
            error:
              'Tanggal Lahir (yyyymmdd) belum valid untuk membuat password default minimal 6 karakter.',
          });
          return;
        }

        const { data: created, error: createErr } =
          await supabaseAdmin.auth.admin.createUser({
            email,
            password: initialPassword,
            email_confirm: true,
            user_metadata: { nip, name },
            ban_duration: isActive ? undefined : AUTH_BAN_DURATION,
          });

        if (createErr || !created.user) {
          res.status(400).json({
            ok: false,
            error: createErr?.message || 'Gagal membuat akun di Supabase Authentication.',
          });
          return;
        }

        existingAuth = {
          id: created.user.id,
          email,
          user_metadata: { nip, name },
        };
        action = 'created';
        isDefaultPassword = Boolean(defaultPassword && initialPassword === defaultPassword);
        passwordUpdatedAt = isDefaultPassword ? null : nowIso;
      } else {
        const updatePayload: {
          email?: string;
          email_confirm?: boolean;
          password?: string;
          ban_duration?: string;
          user_metadata?: Record<string, unknown>;
        } = {
          user_metadata: {
            ...(existingAuth.user_metadata || {}),
            nip,
            ...(name ? { name } : {}),
          },
          ban_duration: isActive ? 'none' : AUTH_BAN_DURATION,
        };

        if (existingAuth.email !== email) {
          updatePayload.email = email;
          updatePayload.email_confirm = true;
        }

        if (mode === 'reset-default') {
          if (!defaultPassword || defaultPassword.length < 6) {
            res.status(400).json({
              ok: false,
              error: 'Tanggal Lahir belum valid untuk reset password default (yyyymmdd).',
            });
            return;
          }
          updatePayload.password = defaultPassword;
          isDefaultPassword = true;
          passwordUpdatedAt = nowIso;
          action = 'password-reset';
        } else if (explicitPassword) {
          updatePayload.password = explicitPassword;
          isDefaultPassword = Boolean(defaultPassword && explicitPassword === defaultPassword);
          passwordUpdatedAt = nowIso;
          action = 'password-updated';
        } else if (mode === 'toggle-active') {
          action = isActive ? 'reactivated' : 'deactivated';
        } else {
          action = 'updated';
        }

        const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
          existingAuth.id,
          updatePayload
        );
        if (updateErr) {
          res.status(400).json({
            ok: false,
            error: updateErr.message || 'Gagal memperbarui akun di Supabase Authentication.',
          });
          return;
        }
      }

      const metaRes = await updateEmployeeAuthMetaSafe(supabaseAdmin, nip, {
        auth_user_id: existingAuth.id,
        ...(isDefaultPassword !== undefined ? { is_default_password: isDefaultPassword } : {}),
        ...(passwordUpdatedAt !== undefined ? { password_updated_at: passwordUpdatedAt } : {}),
      });

      res.json({
        ok: true,
        action,
        authUserId: existingAuth.id,
        isDefaultPassword,
        passwordUpdatedAt: passwordUpdatedAt ?? null,
        warning: metaRes.warning,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menyinkronkan akun Supabase Auth.',
      });
    }
  });

  // Bulk sync for 400++ legacy employees (SuperAdmin only)
  // Creates missing Auth accounts using birth_date (yyyymmdd); NEVER overwrites existing passwords!
  app.post('/api/auth/sync-all-employees', async (req, res) => {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      if (!supabaseAdmin) {
        res.status(503).json({
          ok: false,
          error:
            'SUPABASE_SERVICE_ROLE_KEY atau VITE_SUPABASE_URL belum tersedia di server.',
        });
        return;
      }

      const caller = await verifyCaller(req, supabaseAdmin);
      if (!caller.ok) {
        res.status(caller.status).json({ ok: false, error: caller.error });
        return;
      }
      if (caller.role !== 'SuperAdmin') {
        res.status(403).json({
          ok: false,
          error: 'Hanya SuperAdmin yang dapat menjalankan sinkronisasi massal akun Auth.',
        });
        return;
      }

      const { data: empRows, error: fetchErr } = await supabaseAdmin
        .from('employees')
        .select('nip, full_name, email, birth_date, is_active')
        .is('deleted_at', null);

      if (fetchErr || !empRows) {
        res.status(500).json({
          ok: false,
          error: fetchErr?.message || 'Gagal membaca daftar karyawan dari Supabase.',
        });
        return;
      }

      const { byEmail } = await listAllAuthUsersMap(supabaseAdmin);

      let created = 0;
      let linked = 0;
      let skipped = 0;
      let failed = 0;
      const sampleErrors: string[] = [];

      for (const raw of empRows as Record<string, unknown>[]) {
        const nip = String(raw.nip || '').trim();
        const name = String(raw.full_name || '').trim();
        const email = String(raw.email || '').trim().toLowerCase();
        const isActive = raw.is_active !== false;
        const defaultPw = formatBirthDateToPassword(raw.birth_date);

        if (!nip || !EMAIL_REGEX.test(email)) {
          skipped += 1;
          if (sampleErrors.length < 10) {
            sampleErrors.push(`NIP ${nip || '-'}: email kosong atau tidak valid.`);
          }
          continue;
        }

        const existingAuth = byEmail.get(email);
        if (existingAuth) {
          await supabaseAdmin.auth.admin
            .updateUserById(existingAuth.id, {
              ban_duration: isActive ? 'none' : AUTH_BAN_DURATION,
            })
            .catch(() => {});
          await updateEmployeeAuthMetaSafe(supabaseAdmin, nip, {
            auth_user_id: existingAuth.id,
          });
          linked += 1;
          continue;
        }

        if (!isActive) {
          skipped += 1;
          continue;
        }

        if (!defaultPw || defaultPw.length < 6) {
          skipped += 1;
          if (sampleErrors.length < 10) {
            sampleErrors.push(`NIP ${nip}: tanggal lahir belum valid.`);
          }
          continue;
        }

        const { data: createdUser, error: createErr } =
          await supabaseAdmin.auth.admin.createUser({
            email,
            password: defaultPw,
            email_confirm: true,
            user_metadata: { nip, name },
          });

        if (createErr || !createdUser.user) {
          failed += 1;
          if (sampleErrors.length < 10) {
            sampleErrors.push(
              `NIP ${nip} (${email}): ${createErr?.message || 'gagal dibuat'}`
            );
          }
          continue;
        }

        byEmail.set(email, { id: createdUser.user.id, email });
        await updateEmployeeAuthMetaSafe(supabaseAdmin, nip, {
          auth_user_id: createdUser.user.id,
          is_default_password: true,
          password_updated_at: null,
        });
        created += 1;
      }

      res.json({
        ok: true,
        total: empRows.length,
        created,
        linked,
        skipped,
        failed,
        sampleErrors,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat sinkronisasi massal akun Auth.',
      });
    }
  });

  // Self-service marker called after employee updates their own password via supabase.auth.updateUser
  app.post('/api/auth/mark-password-changed', async (req, res) => {
    try {
      const supabaseAdmin = getSupabaseAdmin();
      if (!supabaseAdmin) {
        res.status(503).json({ ok: false });
        return;
      }
      const caller = await verifyCaller(req, supabaseAdmin);
      if (!caller.ok) {
        res.status(caller.status).json({ ok: false, error: caller.error });
        return;
      }
      if (!caller.empNip) {
        res.json({ ok: true });
        return;
      }
      const nowIso = new Date().toISOString();
      await updateEmployeeAuthMetaSafe(supabaseAdmin, caller.empNip, {
        auth_user_id: caller.user.id,
        is_default_password: false,
        password_updated_at: nowIso,
      });
      res.json({ ok: true, passwordUpdatedAt: nowIso });
    } catch {
      res.status(500).json({ ok: false });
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
