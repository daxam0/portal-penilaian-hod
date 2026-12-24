export const config = {
  matcher: '/:path*',
};

function buildFrameAncestorsCsp(rawOrigins?: string): string {
  const source = (rawOrigins ?? '').trim();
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

export default function middleware(_request: Request): Response {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const csp = buildFrameAncestorsCsp(env?.PORTAL_ORIGIN);
  const headers = new Headers();
  headers.set('x-middleware-next', '1');
  headers.set('Content-Security-Policy', csp);
  return new Response(null, { status: 200, headers });
}
