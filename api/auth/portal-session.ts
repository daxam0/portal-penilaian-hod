import {
  handlePortalSession,
  applyFrameHeaders,
  type PortalRequestLike,
  type PortalResponseLike,
} from '../_lib/portalAuthCore.js';

export default async function handler(req: PortalRequestLike, res: PortalResponseLike) {
  try {
    await handlePortalSession(req, res);
  } catch {
    applyFrameHeaders(res);
    res.status(500);
    res.setHeader('Cache-Control', 'no-store');
    res.json?.({ active: false, error: 'Gagal memeriksa sesi Portal.' });
  }
}
