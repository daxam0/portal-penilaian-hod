import {
  handlePortalAuth,
  MSG_INVALID_SESSION,
  renderPortalErrorHtml,
  applyFrameHeaders,
  type PortalRequestLike,
  type PortalResponseLike,
} from '../_lib/portalAuthCore.js';

export default async function handler(req: PortalRequestLike, res: PortalResponseLike) {
  try {
    await handlePortalAuth(req, res);
  } catch {
    applyFrameHeaders(res);
    res.status(401);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const html = renderPortalErrorHtml(MSG_INVALID_SESSION);
    if (typeof res.send === 'function') res.send(html);
    else res.end?.(html);
  }
}
