import { handleMasterLogin, type ApiRequestLike, type ApiResponseLike } from '../_lib/authCore.js';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  try {
    return await handleMasterLogin(req, res);
  } catch (err) {
    return res.status(500).json({
      matched: false,
      error: err instanceof Error ? err.message : 'Terjadi kesalahan internal server.',
    });
  }
}
