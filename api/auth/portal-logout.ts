import {
  handlePortalLogout,
  applyFrameHeaders,
  type PortalRequestLike,
  type PortalResponseLike,
} from '../_lib/portalAuthCore.js';

export default async function handler(req: PortalRequestLike, res: PortalResponseLike) {
  try {
    await handlePortalLogout(req, res);
  } catch {
    applyFrameHeaders(res);
    res.status(500);
    res.setHeader('Cache-Control', 'no-store');
    res.json?.({ ok: false, error: 'Gagal mengakhiri sesi Portal.' });
  }
}
