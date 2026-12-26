import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

export interface ApiRequestLike {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  json: (payload: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AUTH_BAN_DURATION = '876000h'; // ~100 years while employee is inactive

type AdminSupabaseClient = ReturnType<typeof createClient<any>>;

function getHeader(req: ApiRequestLike, name: string): string {
  const lower = name.toLowerCase();
  const val = req.headers[lower] ?? req.headers[name];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return String(val[0] || '');
  return '';
}

function getBodyObject(req: ApiRequestLike): Record<string, unknown> {
  const raw = req.body;
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

export function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function resolveEnvSupabaseUrl(): string {
  return (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '');
}

function getSupabaseAdmin(overrideUrl?: string): AdminSupabaseClient | null {
  const supabaseUrl = (overrideUrl || resolveEnvSupabaseUrl()).trim().replace(/\/+$/, '');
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

function ensurePostMethod(req: ApiRequestLike, res: ApiResponseLike): boolean {
  const method = (req.method || 'POST').toUpperCase();
  if (method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Metode HTTP tidak diizinkan.' });
    return false;
  }
  return true;
}

async function verifyCaller(
  req: ApiRequestLike,
  supabaseAdmin: AdminSupabaseClient
) {
  const authHeader = getHeader(req, 'authorization');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      ok: false as const,
      status: 401,
      error: 'Sesi login tidak ditemukan. Silakan login ulang.',
    };
  }

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user?.email) {
    return {
      ok: false as const,
      status: 401,
      error: 'Token sesi Supabase tidak valid atau kedaluwarsa.',
    };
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

  const empRow =
    empRows && empRows.length > 0 ? (empRows[0] as Record<string, unknown>) : null;
  if (empRow && empRow.is_active === false && !isEnvMaster) {
    return {
      ok: false as const,
      status: 403,
      error: 'Akun karyawan Anda berstatus non-aktif.',
    };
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
  const byEmail = new Map<
    string,
    {
      id: string;
      email: string;
      user_metadata?: Record<string, unknown>;
      banned_until?: string | null;
    }
  >();
  const byId = new Map<
    string,
    {
      id: string;
      email: string;
      user_metadata?: Record<string, unknown>;
      banned_until?: string | null;
    }
  >();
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
  if (patch.is_default_password !== undefined) {
    cleanPatch.is_default_password = patch.is_default_password;
  }
  if (patch.password_updated_at !== undefined) {
    cleanPatch.password_updated_at = patch.password_updated_at;
  }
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

export function handleHealth(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader?.('Allow', 'GET, HEAD');
    res.status(405).json({ ok: false, error: 'Metode HTTP tidak diizinkan.' });
    return;
  }
  const supabaseUrl = (overrideSupabaseUrl || resolveEnvSupabaseUrl()).trim();
  const hasAnon = Boolean(
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY
  );
  res.status(200).json({
    ok: true,
    supabaseConfigured: Boolean(supabaseUrl && hasAnon),
    serviceRoleConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    masterEnvConfigured: Boolean(process.env.MASTER_ADMIN_EMAIL),
    masterDirectLoginConfigured: Boolean(
      process.env.MASTER_ADMIN_EMAIL && process.env.MASTER_ADMIN_PASSWORD
    ),
    timestamp: new Date().toISOString(),
  });
}

export function handleMasterLogin(req: ApiRequestLike, res: ApiResponseLike) {
  if (!ensurePostMethod(req, res)) return;
  const body = getBodyObject(req);
  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  const masterEmail = (process.env.MASTER_ADMIN_EMAIL || '').trim();
  const masterPassword = process.env.MASTER_ADMIN_PASSWORD || '';

  if (!masterEmail || !masterPassword) {
    res.status(200).json({ matched: false, configured: false });
    return;
  }

  const emailMatch = safeEqualString(
    identifier.toLowerCase(),
    masterEmail.toLowerCase()
  );
  const passwordMatch = safeEqualString(password, masterPassword);

  if (emailMatch && passwordMatch) {
    res.status(200).json({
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
    res.status(401).json({
      matched: false,
      configured: true,
      error: 'Password Akun Master salah.',
    });
    return;
  }

  res.status(200).json({ matched: false, configured: true });
}

export async function handleCheckMaster(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  if (!ensurePostMethod(req, res)) return;
  try {
    const authHeader = getHeader(req, 'authorization');
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const masterEmail = (process.env.MASTER_ADMIN_EMAIL || '').trim();
    const supabaseUrl = overrideSupabaseUrl || resolveEnvSupabaseUrl();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    const anonKey =
      process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

    if (!token || !masterEmail || !supabaseUrl || (!serviceKey && !anonKey)) {
      res.status(200).json({ isMaster: false });
      return;
    }

    const supabaseClient = createClient(supabaseUrl, serviceKey || anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await supabaseClient.auth.getUser(token);
    if (error || !data.user?.email) {
      res.status(200).json({ isMaster: false });
      return;
    }

    const isMaster = safeEqualString(
      data.user.email.toLowerCase(),
      masterEmail.toLowerCase()
    );
    res.status(200).json({ isMaster });
  } catch {
    res.status(200).json({ isMaster: false });
  }
}

export async function handleLookupNip(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  if (!ensurePostMethod(req, res)) return;
  try {
    const body = getBodyObject(req);
    const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
    if (!identifier || identifier.length > 120) {
      res.status(400).json({ error: 'NIP atau Email tidak valid.' });
      return;
    }

    const supabaseUrl = overrideSupabaseUrl || resolveEnvSupabaseUrl();
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    const anonKey =
      process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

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
      .select('email, nip, is_active')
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

    res.status(200).json({
      mode: 'supabase',
      email: employee.email,
      nip: employee.nip,
      is_active: employee.is_active !== false,
    });
  } catch {
    res.status(500).json({ error: 'Terjadi kesalahan pada server autentikasi.' });
  }
}

export async function handleSyncEmployee(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  if (!ensurePostMethod(req, res)) return;
  try {
    const supabaseAdmin = getSupabaseAdmin(overrideSupabaseUrl);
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
        error:
          'Hanya SuperAdmin atau Admin yang dapat menyinkronkan akun Auth karyawan.',
      });
      return;
    }

    const body = getBodyObject(req);
    const nip = typeof body.nip === 'string' ? body.nip.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const previousEmail =
      typeof body.previousEmail === 'string'
        ? body.previousEmail.trim().toLowerCase()
        : '';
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
      res.status(400).json({
        ok: false,
        error: 'Email karyawan tidak valid untuk Supabase Auth.',
      });
      return;
    }
    if (explicitPassword && (explicitPassword.length < 6 || explicitPassword.length > 128)) {
      res.status(400).json({
        ok: false,
        error: 'Password minimal 6 karakter dan maksimal 128 karakter.',
      });
      return;
    }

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
            error:
              'Tanggal Lahir belum valid untuk reset password default (yyyymmdd).',
          });
          return;
        }
        updatePayload.password = defaultPassword;
        isDefaultPassword = true;
        passwordUpdatedAt = nowIso;
        action = 'password-reset';
      } else if (explicitPassword) {
        updatePayload.password = explicitPassword;
        isDefaultPassword = Boolean(
          defaultPassword && explicitPassword === defaultPassword
        );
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
          error:
            updateErr.message || 'Gagal memperbarui akun di Supabase Authentication.',
        });
        return;
      }
    }

    const metaRes = await updateEmployeeAuthMetaSafe(supabaseAdmin, nip, {
      auth_user_id: existingAuth.id,
      ...(isDefaultPassword !== undefined
        ? { is_default_password: isDefaultPassword }
        : {}),
      ...(passwordUpdatedAt !== undefined
        ? { password_updated_at: passwordUpdatedAt }
        : {}),
    });

    res.status(200).json({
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
}

function isAuthUserBanned(bannedUntil?: string | null): boolean {
  if (!bannedUntil) return false;
  const ts = Date.parse(bannedUntil);
  if (!Number.isFinite(ts)) return false;
  return ts > Date.now();
}

export async function handleSyncAllEmployees(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  if (!ensurePostMethod(req, res)) return;
  try {
    const supabaseAdmin = getSupabaseAdmin(overrideSupabaseUrl);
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
        error:
          'Hanya SuperAdmin yang dapat menjalankan sinkronisasi massal akun Auth.',
      });
      return;
    }

    const body = getBodyObject(req);
    const rawOffset = Number(body.offset);
    const offset =
      Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawMaxWrites = Number(body.maxWrites);
    const maxWrites =
      Number.isFinite(rawMaxWrites) && rawMaxWrites > 0
        ? Math.min(15, Math.floor(rawMaxWrites))
        : 8;

    let hasAuthUserIdCol = true;
    let { data: empRows, error: fetchErr } = await supabaseAdmin
      .from('employees')
      .select('nip, full_name, email, birth_date, is_active, auth_user_id')
      .is('deleted_at', null)
      .order('nip', { ascending: true });

    if (
      fetchErr &&
      String(fetchErr.message || '').toLowerCase().includes('auth_user_id')
    ) {
      hasAuthUserIdCol = false;
      const retry = await supabaseAdmin
        .from('employees')
        .select('nip, full_name, email, birth_date, is_active')
        .is('deleted_at', null)
        .order('nip', { ascending: true });
      empRows = retry.data as typeof empRows;
      fetchErr = retry.error;
    }

    if (fetchErr || !empRows) {
      res.status(500).json({
        ok: false,
        error: fetchErr?.message || 'Gagal membaca daftar karyawan dari Supabase.',
      });
      return;
    }

    const rows = empRows as Record<string, unknown>[];
    const total = rows.length;
    if (offset >= total) {
      res.status(200).json({
        ok: true,
        total,
        nextOffset: total,
        done: true,
        created: 0,
        linked: 0,
        skipped: 0,
        connected: 0,
        failed: 0,
        sampleErrors: [],
      });
      return;
    }

    const { byEmail } = await listAllAuthUsersMap(supabaseAdmin);

    let created = 0;
    let linked = 0;
    let skipped = 0;
    let connected = 0;
    let failed = 0;
    const sampleErrors: string[] = [];
    const pushSampleError = (msg: string) => {
      if (sampleErrors.length < 10) sampleErrors.push(msg);
    };

    type SyncTask =
      | {
          kind: 'link';
          nip: string;
          authUserId: string;
          isActive: boolean;
          needsBanUpdate: boolean;
          needsLinkUpdate: boolean;
        }
      | {
          kind: 'create';
          nip: string;
          name: string;
          email: string;
          defaultPw: string;
        };

    const pendingTasks: SyncTask[] = [];
    const queuedCreateEmails = new Set<string>();
    let cursor = offset;

    while (cursor < total && pendingTasks.length < maxWrites) {
      const raw = rows[cursor];
      cursor += 1;

      const nip = String(raw.nip || '').trim();
      const name = String(raw.full_name || '').trim();
      const email = String(raw.email || '').trim().toLowerCase();
      const isActive = raw.is_active !== false;
      const defaultPw = formatBirthDateToPassword(raw.birth_date);

      if (!nip || !EMAIL_REGEX.test(email)) {
        skipped += 1;
        pushSampleError(`NIP ${nip || '-'}: email kosong atau tidak valid.`);
        continue;
      }

      const existingAuth = byEmail.get(email);
      if (existingAuth) {
        const currentlyBanned = isAuthUserBanned(existingAuth.banned_until);
        const needsBanUpdate = currentlyBanned === isActive;
        const dbAuthUserId = hasAuthUserIdCol
          ? String(raw.auth_user_id || '').trim()
          : '';
        const needsLinkUpdate = dbAuthUserId !== existingAuth.id;

        if (!needsBanUpdate && !needsLinkUpdate) {
          skipped += 1;
          connected += 1;
          continue;
        }

        pendingTasks.push({
          kind: 'link',
          nip,
          authUserId: existingAuth.id,
          isActive,
          needsBanUpdate,
          needsLinkUpdate,
        });
        continue;
      }

      if (!isActive) {
        skipped += 1;
        continue;
      }

      if (!defaultPw || defaultPw.length < 6) {
        skipped += 1;
        pushSampleError(`NIP ${nip}: tanggal lahir belum valid.`);
        continue;
      }

      if (queuedCreateEmails.has(email)) {
        skipped += 1;
        pushSampleError(`NIP ${nip} (${email}): email duplikat dalam satu batch.`);
        continue;
      }
      queuedCreateEmails.add(email);

      pendingTasks.push({
        kind: 'create',
        nip,
        name,
        email,
        defaultPw,
      });
    }

    const CONCURRENCY = 4;
    for (let i = 0; i < pendingTasks.length; i += CONCURRENCY) {
      const slice = pendingTasks.slice(i, i + CONCURRENCY);
      await Promise.all(
        slice.map(async (task) => {
          if (task.kind === 'link') {
            try {
              if (task.needsBanUpdate) {
                await supabaseAdmin.auth.admin
                  .updateUserById(task.authUserId, {
                    ban_duration: task.isActive ? 'none' : AUTH_BAN_DURATION,
                  })
                  .catch(() => {});
              }
              if (task.needsLinkUpdate) {
                await updateEmployeeAuthMetaSafe(supabaseAdmin, task.nip, {
                  auth_user_id: task.authUserId,
                });
              }
              linked += 1;
              connected += 1;
            } catch (err) {
              failed += 1;
              pushSampleError(
                `NIP ${task.nip}: ${err instanceof Error ? err.message : 'gagal menautkan akun'}`
              );
            }
            return;
          }

          const { data: createdUser, error: createErr } =
            await supabaseAdmin.auth.admin.createUser({
              email: task.email,
              password: task.defaultPw,
              email_confirm: true,
              user_metadata: { nip: task.nip, name: task.name },
            });

          if (createErr || !createdUser.user) {
            failed += 1;
            pushSampleError(
              `NIP ${task.nip} (${task.email}): ${createErr?.message || 'gagal dibuat'}`
            );
            return;
          }

          byEmail.set(task.email, { id: createdUser.user.id, email: task.email });
          await updateEmployeeAuthMetaSafe(supabaseAdmin, task.nip, {
            auth_user_id: createdUser.user.id,
            is_default_password: true,
            password_updated_at: null,
          });
          created += 1;
          connected += 1;
        })
      );
    }

    res.status(200).json({
      ok: true,
      total,
      nextOffset: cursor,
      done: cursor >= total,
      created,
      linked,
      skipped,
      connected,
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
}

export async function handleMarkPasswordChanged(
  req: ApiRequestLike,
  res: ApiResponseLike,
  overrideSupabaseUrl?: string
) {
  if (!ensurePostMethod(req, res)) return;
  try {
    const supabaseAdmin = getSupabaseAdmin(overrideSupabaseUrl);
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
      res.status(200).json({ ok: true });
      return;
    }
    const nowIso = new Date().toISOString();
    await updateEmployeeAuthMetaSafe(supabaseAdmin, caller.empNip, {
      auth_user_id: caller.user.id,
      is_default_password: false,
      password_updated_at: nowIso,
    });
    res.status(200).json({ ok: true, passwordUpdatedAt: nowIso });
  } catch {
    res.status(500).json({ ok: false });
  }
}
