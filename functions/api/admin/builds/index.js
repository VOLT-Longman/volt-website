// wave2b:builds — 관리자: 빌드 모음 전체 목록(숨긴 빌드 포함). 운영진 추천·숨김은 [id].js.
import { requireAdmin } from '../../../_shared/auth.js';
import { methodNotAllowed } from '../../../_shared/http.js';
import { adminListBuilds } from '../../../_shared/shared-builds.js';

export async function onRequest({ request, env }) {
  const unauthorized = await requireAdmin(request, env);
  if (unauthorized) return unauthorized;
  if (request.method === 'GET') return adminListBuilds(request, env);
  return methodNotAllowed();
}
