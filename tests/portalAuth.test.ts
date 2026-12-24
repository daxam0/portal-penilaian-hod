import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import {
  buildFrameAncestorsCsp,
  handlePortalAuth,
  handlePortalLogout,
  handlePortalSession,
  hashSessionId,
  MSG_EMPLOYEE_INACTIVE,
  MSG_INVALID_SESSION,
  MSG_NIP_NOT_FOUND,
  PORTAL_IDLE_TTL_SECONDS,
  PORTAL_SESSION_COOKIE,
  type PortalAuthDeps,
  type PortalEmployeeRecord,
  type PortalRequestLike,
  type PortalResponseLike,
  type PortalSessionRecord,
} from '../api/_lib/portalAuthCore';

// 64-character hex-like string — must be used verbatim as UTF-8 text, NEVER hex-decoded
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_ORIGIN = 'https://portal.example.com https://portal-staging.example.com';

interface MockResponse extends PortalResponseLike {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: string;
}

function createMockRes(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    headers: {},
    body: '',
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    setHeader(name: string, value: string | string[]) {
      res.headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return res.headers[name.toLowerCase()];
    },
    removeHeader(name: string) {
      delete res.headers[name.toLowerCase()];
    },
    send(payload: unknown) {
      res.body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      return res;
    },
    json(payload: unknown) {
      res.headers['content-type'] = 'application/json; charset=utf-8';
      res.body = JSON.stringify(payload);
      return res;
    },
    end(payload?: unknown) {
      if (payload !== undefined) {
        res.body = typeof payload === 'string' ? payload : String(payload);
      }
      return res;
    },
  };
  return res;
}

function createTestHarness(options?: {
  secret?: string;
  portalOrigin?: string;
  employees?: PortalEmployeeRecord[];
  initialNow?: Date;
}) {
  let currentTime = options?.initialNow ? new Date(options.initialNow) : new Date('2026-12-24T08:00:00.000Z');
  const usedJtis = new Map<string, { sub: string; expiresAt: string }>();
  const sessions = new Map<string, PortalSessionRecord>();
  const employees = options?.employees ?? [
    {
      nip: '0012345',
      email: 'budi@example.com',
      name: 'Budi Santoso',
      is_active: true,
      auth_user_id: 'auth-uid-1',
    },
    {
      nip: '0099999',
      email: 'nonaktif@example.com',
      name: 'Karyawan Nonaktif',
      is_active: false,
      auth_user_id: 'auth-uid-2',
    },
  ];
  const logs: Array<{ level: string; msg: string; meta?: Record<string, unknown> }> = [];

  const deps: PortalAuthDeps = {
    getSecret: () => (options?.secret !== undefined ? options.secret : TEST_SECRET),
    getPortalOrigin: () =>
      options?.portalOrigin !== undefined ? options.portalOrigin : TEST_ORIGIN,
    now: () => new Date(currentTime),
    secureCookies: true,
    logger: {
      error: (msg, meta) => logs.push({ level: 'error', msg, meta }),
      warn: (msg, meta) => logs.push({ level: 'warn', msg, meta }),
    },
    async consumeJti(jti, sub, expiresAtIso) {
      if (usedJtis.has(jti)) {
        return { ok: false, duplicate: true };
      }
      usedJtis.set(jti, { sub, expiresAt: expiresAtIso });
      return { ok: true };
    },
    async purgeExpiredJtis() {
      // no-op in memory harness
    },
    async findEmployeeByNip(nip) {
      // Strict string comparison (leading zeros preserved)
      const match = employees.find((e) => e.nip === nip) ?? null;
      return { employee: match };
    },
    async ensureSupabaseSession(emp) {
      return {
        session: {
          access_token: `sb-access-${emp.nip}`,
          refresh_token: `sb-refresh-${emp.nip}`,
        },
      };
    },
    async createSession(record) {
      sessions.set(record.session_hash, { ...record });
      return { ok: true };
    },
    async getSession(sessionHash) {
      const rec = sessions.get(sessionHash);
      return rec ? { ...rec } : null;
    },
    async touchSession(sessionHash, patch) {
      const existing = sessions.get(sessionHash);
      if (existing) {
        sessions.set(sessionHash, { ...existing, ...patch });
      }
    },
    async deleteSession(sessionHash) {
      sessions.delete(sessionHash);
    },
    verifySupabaseUserMatchesNip: async (token, nip) => token === `sb-access-${nip}`,
  };

  return {
    deps,
    usedJtis,
    sessions,
    logs,
    setTime(d: Date) {
      currentTime = new Date(d);
    },
    advanceSeconds(sec: number) {
      currentTime = new Date(currentTime.getTime() + sec * 1000);
    },
    nowSeconds() {
      return Math.floor(currentTime.getTime() / 1000);
    },
  };
}

async function signPortalToken(params: {
  secret?: string;
  sub?: string | number;
  iss?: string;
  aud?: string;
  iat?: number;
  exp?: number;
  jti?: string;
  alg?: 'HS256' | 'HS384';
}) {
  const key = new TextEncoder().encode(params.secret ?? TEST_SECRET);
  const nowSec = Math.floor(new Date('2026-12-24T08:00:00.000Z').getTime() / 1000);
  const iat = params.iat ?? nowSec;
  const exp = params.exp ?? iat + 60;
  const jti = params.jti ?? crypto.randomUUID();
  const alg = params.alg ?? 'HS256';

  return new SignJWT({})
    .setProtectedHeader({ alg, typ: 'JWT' })
    .setIssuer(params.iss ?? 'portal')
    .setAudience(params.aud ?? 'penilaian')
    .setSubject(params.sub === undefined ? '0012345' : String(params.sub))
    .setIssuedAt(iat)
    .setExpirationTime(exp)
    .setJti(jti)
    .sign(key);
}

function buildFormReq(token: string, cookieHeader?: string): PortalRequestLike {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-proto': 'https',
      ...(cookieHeader ? { cookie: cookieHeader } : {}),
    },
    body: `token=${encodeURIComponent(token)}`,
  };
}

function extractCookiePair(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader || '';
  return raw.split(';')[0] || '';
}

function expectNoLoginForm(html: string) {
  expect(html.toLowerCase()).not.toContain('<form');
  expect(html.toLowerCase()).not.toContain('<input');
  expect(html.toLowerCase()).not.toContain('password');
}

describe('Portal SSO login (POST /auth/portal)', () => {
  it('accepts valid HS256 token, preserves leading-zero NIP, sets hardened cookie without Domain, replaces old session, and responds 303', async () => {
    const h = createTestHarness();
    const oldSid = 'old-browser-sid-123';
    h.sessions.set(hashSessionId(oldSid), {
      session_hash: hashSessionId(oldSid),
      employee_nip: '0088888',
      supabase_access_token: 'old-access',
      supabase_refresh_token: 'old-refresh',
      created_at: '2026-12-24T07:00:00.000Z',
      last_activity_at: '2026-12-24T07:50:00.000Z',
      expires_at: '2026-12-24T09:50:00.000Z',
    });

    const token = await signPortalToken({ sub: '0012345', iat: h.nowSeconds() });
    const req = buildFormReq(token, `${PORTAL_SESSION_COOKIE}=${oldSid}`);
    const res = createMockRes();

    await handlePortalAuth(req, res, h.deps);

    expect(res.statusCode).toBe(303);
    expect(res.headers['location']).toBe('/');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(res.headers['content-security-policy']).toBe(
      'frame-ancestors https://portal.example.com https://portal-staging.example.com'
    );

    const setCookie = String(res.headers['set-cookie'] || '');
    expect(setCookie).toContain(`${PORTAL_SESSION_COOKIE}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain(`Max-Age=${PORTAL_IDLE_TTL_SECONDS}`);
    expect(setCookie).toContain('Path=/');
    expect(setCookie.toLowerCase()).not.toContain('domain=');

    // Old session replaced with new session
    expect(h.sessions.has(hashSessionId(oldSid))).toBe(false);
    expect(h.sessions.size).toBe(1);
    const created = Array.from(h.sessions.values())[0];
    expect(created.employee_nip).toBe('0012345');
  });

  it('rejects expired token with HTTP 401 and no login form', async () => {
    const h = createTestHarness();
    const expiredIat = h.nowSeconds() - 120;
    const token = await signPortalToken({ iat: expiredIat, exp: expiredIat + 60 });
    const res = createMockRes();

    await handlePortalAuth(buildFormReq(token), res, h.deps);

    expect(res.statusCode).toBe(401);
    expect(res.body).toContain(MSG_INVALID_SESSION);
    expectNoLoginForm(res.body);
    // Must never log the raw token
    expect(JSON.stringify(h.logs)).not.toContain(token);
  });

  it('rejects wrong signature (and does NOT hex-decode secret) with HTTP 401', async () => {
    const h = createTestHarness();
    const tokenWrongKey = await signPortalToken({
      secret: 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
      iat: h.nowSeconds(),
    });
    const res1 = createMockRes();
    await handlePortalAuth(buildFormReq(tokenWrongKey), res1, h.deps);
    expect(res1.statusCode).toBe(401);
    expect(res1.body).toContain(MSG_INVALID_SESSION);
    expectNoLoginForm(res1.body);

    // Signing with hex-decoded bytes must fail because Portal uses verbatim UTF-8 text
    const hexBytes = Buffer.from(TEST_SECRET, 'hex');
    const tokenHexDecoded = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer('portal')
      .setAudience('penilaian')
      .setSubject('0012345')
      .setIssuedAt(h.nowSeconds())
      .setExpirationTime(h.nowSeconds() + 60)
      .setJti(crypto.randomUUID())
      .sign(hexBytes);
    const res2 = createMockRes();
    await handlePortalAuth(buildFormReq(tokenHexDecoded), res2, h.deps);
    expect(res2.statusCode).toBe(401);
    expect(res2.body).toContain(MSG_INVALID_SESSION);
  });

  it('rejects wrong iss or aud claims with HTTP 401', async () => {
    const h = createTestHarness();

    const badIss = await signPortalToken({ iss: 'other-portal', iat: h.nowSeconds() });
    const resIss = createMockRes();
    await handlePortalAuth(buildFormReq(badIss), resIss, h.deps);
    expect(resIss.statusCode).toBe(401);
    expect(resIss.body).toContain(MSG_INVALID_SESSION);

    const badAud = await signPortalToken({ aud: 'other-app', iat: h.nowSeconds() });
    const resAud = createMockRes();
    await handlePortalAuth(buildFormReq(badAud), resAud, h.deps);
    expect(resAud.statusCode).toBe(401);
    expect(resAud.body).toContain(MSG_INVALID_SESSION);
  });

  it('rejects algorithms other than HS256 including "none"', async () => {
    const h = createTestHarness();

    const hs384Token = await signPortalToken({ alg: 'HS384', iat: h.nowSeconds() });
    const res384 = createMockRes();
    await handlePortalAuth(buildFormReq(hs384Token), res384, h.deps);
    expect(res384.statusCode).toBe(401);
    expect(res384.body).toContain(MSG_INVALID_SESSION);

    // Manually craft unsigned JWT with alg: "none"
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'portal',
        aud: 'penilaian',
        sub: '0012345',
        iat: h.nowSeconds(),
        exp: h.nowSeconds() + 60,
        jti: crypto.randomUUID(),
      })
    ).toString('base64url');
    const noneToken = `${header}.${payload}.`;
    const resNone = createMockRes();
    await handlePortalAuth(buildFormReq(noneToken), resNone, h.deps);
    expect(resNone.statusCode).toBe(401);
    expect(resNone.body).toContain(MSG_INVALID_SESSION);
    expectNoLoginForm(resNone.body);
  });

  it('rejects reused jti (single-use enforcement)', async () => {
    const h = createTestHarness();
    const jti = crypto.randomUUID();
    const token = await signPortalToken({ jti, iat: h.nowSeconds() });

    const firstRes = createMockRes();
    await handlePortalAuth(buildFormReq(token), firstRes, h.deps);
    expect(firstRes.statusCode).toBe(303);

    const secondRes = createMockRes();
    await handlePortalAuth(buildFormReq(token), secondRes, h.deps);
    expect(secondRes.statusCode).toBe(401);
    expect(secondRes.body).toContain(MSG_INVALID_SESSION);
    expectNoLoginForm(secondRes.body);
    expect(JSON.stringify(h.logs)).not.toContain(token);
  });

  it('rejects unknown NIP (and treats missing leading zero as distinct) with exact 401 message', async () => {
    const h = createTestHarness();
    // "12345" must NOT match stored "0012345"
    const token = await signPortalToken({ sub: '12345', iat: h.nowSeconds() });
    const res = createMockRes();

    await handlePortalAuth(buildFormReq(token), res, h.deps);

    expect(res.statusCode).toBe(401);
    expect(res.body).toContain(MSG_NIP_NOT_FOUND);
    expectNoLoginForm(res.body);
  });

  it('rejects inactive employee with HTTP 401 and no login form', async () => {
    const h = createTestHarness();
    const token = await signPortalToken({ sub: '0099999', iat: h.nowSeconds() });
    const res = createMockRes();

    await handlePortalAuth(buildFormReq(token), res, h.deps);

    expect(res.statusCode).toBe(401);
    expect(res.body).toContain(MSG_EMPLOYEE_INACTIVE);
    expectNoLoginForm(res.body);
  });

  it('rejects all tokens and logs error when PORTAL_JWT_SECRET is empty', async () => {
    const h = createTestHarness({ secret: '' });
    const token = await signPortalToken({ iat: h.nowSeconds() });
    const res = createMockRes();

    await handlePortalAuth(buildFormReq(token), res, h.deps);

    expect(res.statusCode).toBe(401);
    expect(res.body).toContain(MSG_INVALID_SESSION);
    expect(h.logs.some((l) => l.level === 'error' && l.msg.includes('PORTAL_JWT_SECRET'))).toBe(true);
    expect(JSON.stringify(h.logs)).not.toContain(token);
  });

  it('responds 405 with Allow: POST for GET and other HTTP methods', async () => {
    const h = createTestHarness();
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = createMockRes();
      await handlePortalAuth({ method, headers: {} }, res, h.deps);
      expect(res.statusCode).toBe(405);
      expect(res.headers['allow']).toBe('POST');
    }
  });

  it('slides session window on activity and expires after 2 hours of inactivity', async () => {
    const h = createTestHarness();
    const token = await signPortalToken({ sub: '0012345', iat: h.nowSeconds() });
    const loginRes = createMockRes();
    await handlePortalAuth(buildFormReq(token), loginRes, h.deps);
    expect(loginRes.statusCode).toBe(303);

    const cookiePair = extractCookiePair(loginRes.headers['set-cookie']);

    // Activity after 90 minutes should still be valid and slide expiration forward
    h.advanceSeconds(90 * 60);
    const activeRes = createMockRes();
    await handlePortalSession(
      { method: 'GET', headers: { cookie: cookiePair, 'x-forwarded-proto': 'https' } },
      activeRes,
      h.deps
    );
    expect(activeRes.statusCode).toBe(200);
    const activeJson = JSON.parse(activeRes.body);
    expect(activeJson.active).toBe(true);
    expect(activeJson.nip).toBe('0012345');
    expect(activeJson.session.access_token).toBe('sb-access-0012345');

    // Another 90 minutes later (180 min from login, but only 90 min since last activity) -> still active
    h.advanceSeconds(90 * 60);
    const stillActiveRes = createMockRes();
    await handlePortalSession(
      { method: 'GET', headers: { cookie: cookiePair, 'x-forwarded-proto': 'https' } },
      stillActiveRes,
      h.deps
    );
    expect(JSON.parse(stillActiveRes.body).active).toBe(true);

    // 2 hours of inactivity -> expired and cookie cleared
    h.advanceSeconds(2 * 60 * 60);
    const expiredRes = createMockRes();
    await handlePortalSession(
      { method: 'GET', headers: { cookie: cookiePair, 'x-forwarded-proto': 'https' } },
      expiredRes,
      h.deps
    );
    expect(JSON.parse(expiredRes.body).active).toBe(false);
    expect(String(expiredRes.headers['set-cookie'] || '')).toContain('Max-Age=0');
  });

  it('clears server session and cookie on logout', async () => {
    const h = createTestHarness();
    const token = await signPortalToken({ sub: '0012345', iat: h.nowSeconds() });
    const loginRes = createMockRes();
    await handlePortalAuth(buildFormReq(token), loginRes, h.deps);
    const cookiePair = extractCookiePair(loginRes.headers['set-cookie']);
    expect(h.sessions.size).toBe(1);

    const logoutRes = createMockRes();
    await handlePortalLogout(
      { method: 'POST', headers: { cookie: cookiePair, 'x-forwarded-proto': 'https' } },
      logoutRes,
      h.deps
    );
    expect(logoutRes.statusCode).toBe(200);
    expect(h.sessions.size).toBe(0);
    expect(String(logoutRes.headers['set-cookie'] || '')).toContain('Max-Age=0');
  });

  it('builds safe CSP frame-ancestors header from space-separated PORTAL_ORIGIN', () => {
    expect(
      buildFrameAncestorsCsp('https://portal.co.id https://staging.portal.co.id/path javascript:alert(1)')
    ).toBe('frame-ancestors https://portal.co.id https://staging.portal.co.id');
    expect(buildFrameAncestorsCsp('')).toBe("frame-ancestors 'self'");
  });
});
