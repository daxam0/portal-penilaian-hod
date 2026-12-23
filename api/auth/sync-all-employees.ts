import { handleSyncAllEmployees, type ApiRequestLike, type ApiResponseLike } from '../_lib/authCore';

export default function handler(req: ApiRequestLike, res: ApiResponseLike) {
  return handleSyncAllEmployees(req, res);
}
