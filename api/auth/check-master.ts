import { handleCheckMaster, type ApiRequestLike, type ApiResponseLike } from '../_lib/authCore';

export default function handler(req: ApiRequestLike, res: ApiResponseLike) {
  return handleCheckMaster(req, res);
}
