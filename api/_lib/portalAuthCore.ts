import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { jwtVerify } from 'jose';
import type { IncomingMessage } from 'http';

export const PORTAL_SESSION_COOKIE = 'penilaian_portal_sid';
export const PORTAL_IDLE_TTL_SECONDS = 2 * 60 * 60; // 2 hours
export const PORTAL_CLOCK_TOLERANCE_SECONDS = 30;
export const PORTAL_ISSUER = 'portal';
export const PORTAL_AUDIENCE = 'penilaian';

export const MSG_INVALID_SESSION =
  'Sesi tidak berlaku. Buka ulang dari menu Penilaian di Portal.';
export const MSG_NIP_NOT_FOUND = 'NIP Anda tidak terdaftar di penilaian ini.';
export const MSG_EMPLOYEE_INACTIVE = 'Akun karyawan Anda berstatus non-aktif.';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface PortalRequestLike {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  rawBody?: unknown;
  on?: IncomingMessage['on'];
}

export interface PortalResponseLike {
  status: (code: number) => PortalResponseLike;
  setHeader: (name: string, value: string | string[]) => unknown;
  getHeader?: (name: string) => unknown;
  removeHeader?: (name: string) => unknown;
  send?: (body: unknown) => unknown;
  json?: (body: unknown) => unknown;
  end?: (body?: unknown) => unknown;
}

export interface PortalEmployeeRecord {
  nip: string;
  email: string | null;
  name?: string | null;
  birth_date?: string | null;
  is_active: boolean | null;
  auth_user_id?: string | null;
}

export interface PortalSessionRecord {
  session_hash: string;
  employee_nip: string;
  supabase_access_token: string | null;
  supabase_refresh_token: string | null;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
}

export interface PortalSupabaseTokens {
  access_token: string;
  refresh_token: string;
}

export interface PortalAuthDeps {
  getSecret: () => string;
  getPortalOrigin: () => string;
  now: () => Date;
  consumeJti: (jti: string, sub: string, expiresAtIso: string) => Promise<{ ok: boolean; duplicate?: boolean; error?: string }>;
  purgeExpiredJtis?: (nowIso: string) => Promise<void>;
  findEmployeeByNip: (nip: string) => Promise<{ employee: PortalEmployeeRecord | null; error?: string }>;
  ensureSupabaseSession: (employee: PortalEmployeeRecord) => Promise<{ session: PortalSupabaseTokens | null; error?: string }>;
  createSession: (record: PortalSessionRecord) => Promise<{ ok: boolean; error?: string }>;
  getSession: (sessionHash: string) => Promise<PortalSessionRecord | null>;
  touchSession: (
    sessionHash: string,
    patch: {
      last_activity_at: string;
      expires_at: string;
      supabase_access_token?: string | null;
      supabase_refresh_token?: string | null;
    }
  ) => Promise<void>;
  deleteSession: (sessionHash: string) => Promise<void>;
  verifySupabaseUserMatchesNip?: (accessToken: string, nip: string) => Promise<boolean>;
  logger?: {
    error: (msg: string, meta?: Record<string, unknown>) => void;
    warn: (msg: string, meta?: Record<string, unknown>) => void;
  };
  secureCookies?: boolean;
}

function getHeader(req: PortalRequestLike, name: string): string {
  const lower = name.toLowerCase();
  const val = req.headers[lower] ?? req.headers[name];
  if (typeof val === 'string') return val;
  if (Array.isArray(val) && val.length > 0) return String(val[0] || '');
  return '';
}

function resolveEnvSupabaseUrl(overrideUrl?: string): string {
  return (
    overrideUrl ||
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
}

function resolveEnvAnonKey(): string {
  return (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
}

function formatBirthDateToPassword(birthDate: unknown): string {
  const clean = typeof birthDate === 'string' ? birthDate.trim().slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return '';
  return clean.replace(/-/g, '');
}

export function hashSessionId(sid: string): string {
  return crypto.createHash('sha256').update(sid).digest('hex');
}

export function generateSessionId(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function parseCookies(cookieHeader: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function buildPortalSessionCookie(
  sid: string,
  options?: { secure?: boolean; maxAge?: number }
): string {
  const secure = options?.secure !== false;
  const maxAge = options?.maxAge ?? PORTAL_IDLE_TTL_SECONDS;
  // Intentionally NO Domain attribute so the cookie stays scoped to this subdomain only.
  const parts = [
    `${PORTAL_SESSION_COOKIE}=${encodeURIComponent(sid)}`,
    'Path=/',
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  return parts.join('; ');
}

export function buildClearedPortalSessionCookie(options?: { secure?: boolean }): string {
  const secure = options?.secure !== false;
  const parts = [
    `${PORTAL_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
    'SameSite=Lax',
    'Max-Age=0',
  ];
  return parts.join('; ');
}

export function buildFrameAncestorsCsp(rawOrigins?: string): string {
  const source = (rawOrigins ?? process.env.PORTAL_ORIGIN ?? '').trim();
  if (!source) {
    return "frame-ancestors 'self'";
  }
  const tokens = source.split(/\s+/).filter(Boolean);
  const valid: string[] = [];
  for (const tok of tokens) {
    if (tok === "'self'" || tok === "'none'") {
      if (!valid.includes(tok)) valid.push(tok);
      continue;
    }
    try {
      const parsed = new URL(tok);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        const origin = parsed.origin;
        if (!/[\r\n;,\s]/.test(origin) && !valid.includes(origin)) {
          valid.push(origin);
        }
      }
    } catch {
      // Ignore invalid origin entries safely
    }
  }
  if (valid.length === 0) {
    return "frame-ancestors 'self'";
  }
  return `frame-ancestors ${valid.join(' ')}`;
}

export function applyFrameHeaders(
  res: PortalResponseLike,
  rawPortalOrigin?: string
): void {
  const csp = buildFrameAncestorsCsp(rawPortalOrigin);
  res.removeHeader?.('X-Frame-Options');
  res.removeHeader?.('x-frame-options');
  res.setHeader('Content-Security-Policy', csp);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPortalErrorHtml(message: string): string {
  const safeMessage = escapeHtml(message);
  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Akses Ditolak — Penilaian</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background: #f8fafc;
      color: #0f172a;
    }
    .card {
      width: 100%;
      max-width: 340px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 28px 22px;
      text-align: center;
      box-shadow: 0 8px 24px -12px rgba(15, 23, 42, 0.14);
    }
    .icon-wrap {
      width: 48px;
      height: 48px;
      margin: 0 auto 16px;
      border-radius: 14px;
      background: #fff7ed;
      border: 1px solid #fed7aa;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ea580c;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 17px;
      font-weight: 700;
      letter-spacing: -0.01em;
      color: #0f172a;
    }
    p {
      margin: 0;
      font-size: 14px;
      line-height: 1.55;
      color: #475569;
    }
  </style>
</head>
<body>
  <main class="card" role="alert">
    <div class="icon-wrap" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
    </div>
    <h1>Tidak Dapat Membuka Penilaian</h1>
    <p>${safeMessage}</p>
  </main>
</body>
</html>`;
}

function sendHtml(res: PortalResponseLike, status: number, html: string) {
  res.status(status);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.send === 'function') {
    res.send(html);
  } else if (typeof res.end === 'function') {
    res.end(html);
  }
}

function sendJson(res: PortalResponseLike, status: number, payload: unknown) {
  res.status(status);
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.json === 'function') {
    res.json(payload);
  } else {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const serialized = JSON.stringify(payload);
    if (typeof res.send === 'function') {
      res.send(serialized);
    } else if (typeof res.end === 'function') {
      res.end(serialized);
    }
  }
}

function sendRedirect303(res: PortalResponseLike, location: string) {
  res.status(303);
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  if (typeof res.end === 'function') {
    res.end();
  } else if (typeof res.send === 'function') {
    res.send('');
  }
}

async function readStreamBody(req: PortalRequestLike): Promise<string> {
  if (typeof req.on !== 'function') return '';
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const maxBytes = 64 * 1024;
    req.on?.('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes <= maxBytes) {
        chunks.push(buf);
      }
    });
    req.on?.('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on?.('error', () => {
      resolve('');
    });
  });
}

export async function extractFormToken(req: PortalRequestLike): Promise<string> {
  const body = req.body;
  if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
    const rec = body as Record<string, unknown>;
    if (typeof rec.token === 'string') return rec.token.trim();
    if (Array.isArray(rec.token) && typeof rec.token[0] === 'string') {
      return rec.token[0].trim();
    }
  }

  let raw = '';
  if (typeof body === 'string') {
    raw = body;
  } else if (Buffer.isBuffer(body)) {
    raw = body.toString('utf8');
  } else if (typeof req.rawBody === 'string') {
    raw = req.rawBody;
  } else if (Buffer.isBuffer(req.rawBody)) {
    raw = req.rawBody.toString('utf8');
  } else {
    raw = await readStreamBody(req);
  }

  if (!raw) return '';
  const params = new URLSearchParams(raw);
  return (params.get('token') || '').trim();
}

function getJsonBody(req: PortalRequestLike): Record<string, unknown> {
  const body = req.body;
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof body === 'object' && !Buffer.isBuffer(body)
    ? (body as Record<string, unknown>)
    : {};
}

export function isRequestSecure(req: PortalRequestLike, override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  const proto = getHeader(req, 'x-forwarded-proto').split(',')[0]?.trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http' && process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    return false;
  }
  return true;
}

export function createSupabasePortalDeps(overrideSupabaseUrl?: string): PortalAuthDeps | null {
  const supabaseUrl = resolveEnvSupabaseUrl(overrideSupabaseUrl);
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = resolveEnvAnonKey() || serviceKey;

  if (!supabaseUrl || !serviceKey) {
    return null;
  }

  const supabaseAdmin = createClient<any>(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const createEphemeralAuthClient = () =>
    createClient<any>(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

  return {
    getSecret: () => process.env.PORTAL_JWT_SECRET ?? '',
    getPortalOrigin: () => process.env.PORTAL_ORIGIN ?? '',
    now: () => new Date(),

    async consumeJti(jti, sub, expiresAtIso) {
      const { error } = await supabaseAdmin.from('portal_used_jtis').insert({
        jti,
        sub,
        expires_at: expiresAtIso,
      });
      if (error) {
        const code = String((error as { code?: string }).code || '');
        const msg = String(error.message || '').toLowerCase();
        if (code === '23505' || msg.includes('duplicate key')) {
          return { ok: false, duplicate: true };
        }
        return { ok: false, error: error.message };
      }
      return { ok: true };
    },

    async purgeExpiredJtis(nowIso) {
      await supabaseAdmin.from('portal_used_jtis').delete().lt('expires_at', nowIso);
      await supabaseAdmin.from('portal_sessions').delete().lt('expires_at', nowIso);
    },

    async findEmployeeByNip(nip) {
      const { data, error } = await supabaseAdmin
        .from('employees')
        .select('nip, full_name, email, birth_date, is_active, auth_user_id')
        .eq('nip', nip)
        .is('deleted_at', null)
        .limit(1);

      if (error) {
        // Legacy fallback if auth_user_id column does not exist yet
        const code = String((error as { code?: string }).code || '');
        const msg = String(error.message || '').toLowerCase();
        if (code === '42703' || msg.includes('auth_user_id')) {
          const retry = await supabaseAdmin
            .from('employees')
            .select('nip, full_name, email, birth_date, is_active')
            .eq('nip', nip)
            .is('deleted_at', null)
            .limit(1);
          if (retry.error) {
            return { employee: null, error: retry.error.message };
          }
          const raw = retry.data?.[0] as (Omit<PortalEmployeeRecord, 'name'> & { full_name?: string | null }) | undefined;
          return {
            employee: raw
              ? { ...raw, name: raw.full_name ?? null }
              : null,
          };
        }
        return { employee: null, error: error.message };
      }

      const raw = data?.[0] as (Omit<PortalEmployeeRecord, 'name'> & { full_name?: string | null }) | undefined;
      return {
        employee: raw
          ? { ...raw, name: raw.full_name ?? null }
          : null,
      };
    },

    async ensureSupabaseSession(employee) {
      const email = String(employee.email || '').trim().toLowerCase();
      if (!EMAIL_REGEX.test(email)) {
        return {
          session: null,
          error: 'Email karyawan belum valid untuk membuat sesi autentikasi.',
        };
      }

      let authUserId = employee.auth_user_id || null;
      let existingUserBanned = false;

      if (authUserId) {
        const { data: byIdData } = await supabaseAdmin.auth.admin.getUserById(authUserId);
        if (byIdData?.user) {
          const bannedUntil = (byIdData.user as { banned_until?: string | null }).banned_until;
          if (bannedUntil && Number.isFinite(Date.parse(bannedUntil)) && Date.parse(bannedUntil) > Date.now()) {
            existingUserBanned = true;
          }
        } else {
          authUserId = null;
        }
      }

      if (!authUserId) {
        // Look up by email across pages in case auth_user_id was not linked yet
        for (let page = 1; page <= 10; page += 1) {
          const { data: listed, error: listErr } = await supabaseAdmin.auth.admin.listUsers({
            page,
            perPage: 1000,
          });
          if (listErr || !listed?.users) break;
          const match = listed.users.find(
            (u) => (u.email || '').trim().toLowerCase() === email
          );
          if (match) {
            authUserId = match.id;
            const bannedUntil = (match as { banned_until?: string | null }).banned_until;
            if (bannedUntil && Number.isFinite(Date.parse(bannedUntil)) && Date.parse(bannedUntil) > Date.now()) {
              existingUserBanned = true;
            }
            break;
          }
          if (listed.users.length < 1000) break;
        }
      }

      if (!authUserId) {
        const defaultPass = formatBirthDateToPassword(employee.birth_date);
        const initialPassword =
          defaultPass.length >= 6 ? defaultPass : crypto.randomBytes(24).toString('base64url');
        const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
          email,
          password: initialPassword,
          email_confirm: true,
          user_metadata: {
            nip: employee.nip,
            ...(employee.name ? { name: employee.name } : {}),
          },
        });
        if (createErr || !created?.user) {
          return {
            session: null,
            error: createErr?.message || 'Gagal membuat akun Auth otomatis.',
          };
        }
        authUserId = created.user.id;
        // Best-effort link auth_user_id on employees
        await supabaseAdmin
          .from('employees')
          .update({ auth_user_id: authUserId })
          .eq('nip', employee.nip);
      } else {
        if (existingUserBanned) {
          await supabaseAdmin.auth.admin.updateUserById(authUserId, {
            ban_duration: 'none',
          });
        }
        if (!employee.auth_user_id) {
          await supabaseAdmin
            .from('employees')
            .update({ auth_user_id: authUserId })
            .eq('nip', employee.nip);
        }
      }

      const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });
      const tokenHash = linkData?.properties?.hashed_token;
      if (linkErr || !tokenHash) {
        return {
          session: null,
          error: linkErr?.message || 'Gagal menerbitkan token sesi Supabase.',
        };
      }

      const ephemeral = createEphemeralAuthClient();
      const { data: otpData, error: otpErr } = await ephemeral.auth.verifyOtp({
        type: 'magiclink',
        token_hash: tokenHash,
      });
      if (otpErr || !otpData?.session?.access_token || !otpData?.session?.refresh_token) {
        return {
          session: null,
          error: otpErr?.message || 'Gagal memverifikasi sesi Supabase untuk karyawan.',
        };
      }

      return {
        session: {
          access_token: otpData.session.access_token,
          refresh_token: otpData.session.refresh_token,
        },
      };
    },

    async createSession(record) {
      const { error } = await supabaseAdmin.from('portal_sessions').insert(record);
      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true };
    },

    async getSession(sessionHash) {
      const { data, error } = await supabaseAdmin
        .from('portal_sessions')
        .select(
          'session_hash, employee_nip, supabase_access_token, supabase_refresh_token, created_at, last_activity_at, expires_at'
        )
        .eq('session_hash', sessionHash)
        .limit(1);
      if (error || !data || data.length === 0) return null;
      return data[0] as PortalSessionRecord;
    },

    async touchSession(sessionHash, patch) {
      await supabaseAdmin
        .from('portal_sessions')
        .update(patch)
        .eq('session_hash', sessionHash);
    },

    async deleteSession(sessionHash) {
      await supabaseAdmin
        .from('portal_sessions')
        .delete()
        .eq('session_hash', sessionHash);
    },

    async verifySupabaseUserMatchesNip(accessToken, nip) {
      const { data: userData, error } = await supabaseAdmin.auth.getUser(accessToken);
      if (error || !userData?.user?.email) return false;
      const email = userData.user.email.trim().toLowerCase();
      const { data: empRows } = await supabaseAdmin
        .from('employees')
        .select('nip, email, is_active')
        .eq('nip', nip)
        .is('deleted_at', null)
        .limit(1);
      const emp = empRows?.[0] as { nip?: string; email?: string; is_active?: boolean } | undefined;
      if (!emp || emp.is_active === false) return false;
      return String(emp.email || '').trim().toLowerCase() === email;
    },
  };
}

export async function handlePortalAuth(
  req: PortalRequestLike,
  res: PortalResponseLike,
  deps?: PortalAuthDeps | null,
  overrideSupabaseUrl?: string
): Promise<void> {
  const effectiveDeps = deps === undefined ? createSupabasePortalDeps(overrideSupabaseUrl) : deps;
  const portalOrigin = effectiveDeps?.getPortalOrigin() ?? process.env.PORTAL_ORIGIN;
  applyFrameHeaders(res, portalOrigin);

  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const msg = 'Method Not Allowed';
    if (typeof res.send === 'function') res.send(msg);
    else res.end?.(msg);
    return;
  }

  const log = effectiveDeps?.logger ?? console;
  const secretRaw = effectiveDeps ? effectiveDeps.getSecret() : process.env.PORTAL_JWT_SECRET ?? '';
  if (!secretRaw || secretRaw.trim().length === 0) {
    log.error('[portal-auth] PORTAL_JWT_SECRET is missing or empty; rejecting request');
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  if (!effectiveDeps) {
    log.error('[portal-auth] Supabase server configuration is missing; rejecting request');
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  const token = await extractFormToken(req);
  if (!token) {
    log.warn('[portal-auth] rejected', { reason: 'missing_token' });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  // Secret is used verbatim as UTF-8 text (NEVER hex-decoded).
  const secret = new TextEncoder().encode(secretRaw);

  const now = effectiveDeps.now();
  let sub = '';
  let jti = '';
  let exp = 0;

  try {
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ['HS256'],
      issuer: PORTAL_ISSUER,
      audience: PORTAL_AUDIENCE,
      clockTolerance: PORTAL_CLOCK_TOLERANCE_SECONDS,
      currentDate: now,
      requiredClaims: ['sub', 'iat', 'exp', 'jti'],
    });

    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      log.warn('[portal-auth] rejected', { reason: 'invalid_sub_claim' });
      sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
      return;
    }
    if (typeof payload.jti !== 'string' || !UUID_V4_REGEX.test(payload.jti)) {
      log.warn('[portal-auth] rejected', { sub: payload.sub, reason: 'invalid_jti_claim' });
      sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
      return;
    }
    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) {
      log.warn('[portal-auth] rejected', { jti: payload.jti, sub: payload.sub, reason: 'invalid_iat_claim' });
      sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
      return;
    }
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      log.warn('[portal-auth] rejected', { jti: payload.jti, sub: payload.sub, reason: 'invalid_exp_claim' });
      sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
      return;
    }

    // Preserve NIP verbatim as string (leading zeros intact).
    sub = payload.sub;
    jti = payload.jti;
    exp = payload.exp;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : 'jwt_verify_failed';
    log.warn('[portal-auth] rejected', { reason: code });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  const jtiExpiresAtIso = new Date((exp + PORTAL_CLOCK_TOLERANCE_SECONDS) * 1000).toISOString();

  // Atomically reserve jti in persistent storage (never in process memory).
  const consumeRes = await effectiveDeps.consumeJti(jti, sub, jtiExpiresAtIso);
  if (!consumeRes.ok) {
    log.warn('[portal-auth] rejected', {
      jti,
      sub,
      reason: consumeRes.duplicate ? 'jti_replayed' : 'jti_store_error',
    });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  if (effectiveDeps.purgeExpiredJtis) {
    effectiveDeps.purgeExpiredJtis(now.toISOString()).catch(() => {
      // Opportunistic cleanup must not block authentication
    });
  }

  // Exact string match for NIP (no numeric conversion).
  const empRes = await effectiveDeps.findEmployeeByNip(sub);
  if (empRes.error) {
    log.error('[portal-auth] employee_lookup_failed', { jti, sub, reason: empRes.error });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  if (!empRes.employee) {
    log.warn('[portal-auth] rejected', { jti, sub, reason: 'nip_not_found' });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_NIP_NOT_FOUND));
    return;
  }

  if (empRes.employee.is_active === false) {
    log.warn('[portal-auth] rejected', { jti, sub, reason: 'employee_inactive' });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_EMPLOYEE_INACTIVE));
    return;
  }

  const sessionRes = await effectiveDeps.ensureSupabaseSession(empRes.employee);
  if (!sessionRes.session) {
    log.error('[portal-auth] supabase_session_failed', {
      jti,
      sub,
      reason: sessionRes.error || 'missing_session',
    });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  // Replace any previous Portal session in this browser (including another user's).
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const oldSid = cookies[PORTAL_SESSION_COOKIE];
  if (oldSid) {
    await effectiveDeps.deleteSession(hashSessionId(oldSid)).catch(() => {});
  }

  const newSid = generateSessionId();
  const newSessionHash = hashSessionId(newSid);
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + PORTAL_IDLE_TTL_SECONDS * 1000).toISOString();

  const createRes = await effectiveDeps.createSession({
    session_hash: newSessionHash,
    employee_nip: empRes.employee.nip,
    supabase_access_token: sessionRes.session.access_token,
    supabase_refresh_token: sessionRes.session.refresh_token,
    created_at: nowIso,
    last_activity_at: nowIso,
    expires_at: expiresAtIso,
  });

  if (!createRes.ok) {
    log.error('[portal-auth] session_create_failed', {
      jti,
      sub,
      reason: createRes.error || 'insert_failed',
    });
    sendHtml(res, 401, renderPortalErrorHtml(MSG_INVALID_SESSION));
    return;
  }

  const secure = isRequestSecure(req, effectiveDeps.secureCookies);
  res.setHeader(
    'Set-Cookie',
    buildPortalSessionCookie(newSid, { secure, maxAge: PORTAL_IDLE_TTL_SECONDS })
  );
  sendRedirect303(res, '/');
}

export async function handlePortalSession(
  req: PortalRequestLike,
  res: PortalResponseLike,
  deps?: PortalAuthDeps | null,
  overrideSupabaseUrl?: string
): Promise<void> {
  const effectiveDeps = deps === undefined ? createSupabasePortalDeps(overrideSupabaseUrl) : deps;
  const portalOrigin = effectiveDeps?.getPortalOrigin() ?? process.env.PORTAL_ORIGIN;
  applyFrameHeaders(res, portalOrigin);

  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    sendJson(res, 405, { active: false, error: 'Method Not Allowed' });
    return;
  }

  const secure = isRequestSecure(req, effectiveDeps?.secureCookies);
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const sid = cookies[PORTAL_SESSION_COOKIE];

  if (!sid || !effectiveDeps) {
    sendJson(res, 200, { active: false });
    return;
  }

  const sessionHash = hashSessionId(sid);
  const record = await effectiveDeps.getSession(sessionHash);
  if (!record) {
    res.setHeader('Set-Cookie', buildClearedPortalSessionCookie({ secure }));
    sendJson(res, 200, { active: false });
    return;
  }

  const now = effectiveDeps.now();
  const nowMs = now.getTime();
  const expiresMs = Date.parse(record.expires_at);
  const lastActivityMs = Date.parse(record.last_activity_at);
  const maxIdleMs = PORTAL_IDLE_TTL_SECONDS * 1000;

  if (
    !Number.isFinite(expiresMs) ||
    expiresMs <= nowMs ||
    !Number.isFinite(lastActivityMs) ||
    nowMs - lastActivityMs >= maxIdleMs
  ) {
    await effectiveDeps.deleteSession(sessionHash).catch(() => {});
    res.setHeader('Set-Cookie', buildClearedPortalSessionCookie({ secure }));
    sendJson(res, 200, { active: false, expired: true });
    return;
  }

  const nowIso = now.toISOString();
  const nextExpiresIso = new Date(nowMs + maxIdleMs).toISOString();
  const patch: {
    last_activity_at: string;
    expires_at: string;
    supabase_access_token?: string | null;
    supabase_refresh_token?: string | null;
  } = {
    last_activity_at: nowIso,
    expires_at: nextExpiresIso,
  };

  let responseAccess = record.supabase_access_token;
  let responseRefresh = record.supabase_refresh_token;

  if (method === 'POST') {
    const body = getJsonBody(req);
    const incomingAccess =
      typeof body.access_token === 'string' ? body.access_token.trim() : '';
    const incomingRefresh =
      typeof body.refresh_token === 'string' ? body.refresh_token.trim() : '';
    if (incomingAccess && incomingRefresh && effectiveDeps.verifySupabaseUserMatchesNip) {
      const matches = await effectiveDeps.verifySupabaseUserMatchesNip(
        incomingAccess,
        record.employee_nip
      );
      if (matches) {
        patch.supabase_access_token = incomingAccess;
        patch.supabase_refresh_token = incomingRefresh;
        responseAccess = incomingAccess;
        responseRefresh = incomingRefresh;
      }
    }
  }

  await effectiveDeps.touchSession(sessionHash, patch);
  res.setHeader(
    'Set-Cookie',
    buildPortalSessionCookie(sid, { secure, maxAge: PORTAL_IDLE_TTL_SECONDS })
  );

  sendJson(res, 200, {
    active: true,
    nip: record.employee_nip,
    expiresAt: nextExpiresIso,
    session:
      responseAccess && responseRefresh
        ? {
            access_token: responseAccess,
            refresh_token: responseRefresh,
          }
        : null,
  });
}

export async function handlePortalLogout(
  req: PortalRequestLike,
  res: PortalResponseLike,
  deps?: PortalAuthDeps | null,
  overrideSupabaseUrl?: string
): Promise<void> {
  const effectiveDeps = deps === undefined ? createSupabasePortalDeps(overrideSupabaseUrl) : deps;
  const portalOrigin = effectiveDeps?.getPortalOrigin() ?? process.env.PORTAL_ORIGIN;
  applyFrameHeaders(res, portalOrigin);

  const method = (req.method || 'POST').toUpperCase();
  if (method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return;
  }

  const secure = isRequestSecure(req, effectiveDeps?.secureCookies);
  const cookies = parseCookies(getHeader(req, 'cookie'));
  const sid = cookies[PORTAL_SESSION_COOKIE];
  if (sid && effectiveDeps) {
    await effectiveDeps.deleteSession(hashSessionId(sid)).catch(() => {});
  }

  res.setHeader('Set-Cookie', buildClearedPortalSessionCookie({ secure }));
  sendJson(res, 200, { ok: true });
}
