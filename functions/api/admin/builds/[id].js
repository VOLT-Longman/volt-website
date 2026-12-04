// wave2b:builds — 관리자: 빌드 한 개의 운영진 추천(staffPick · pickNote)과 숨김(hidden)을 바꾼다.
import { requireAdmin } from '../../../_shared/auth.js';
import { methodNotAllowed } from '../../../_shared/http.js';
import { adminUpdateBuild } from '../../../_shared/shared-builds.js';

export async function onRequest({ request, env, params }) {
  const unauthorized = await requireAdmin(request, env);
  if (unauthorized) return unauthorized;
  if (request.method === 'PUT') return adminUpdateBuild(request, env, params?.id);
  return methodNotAllowed();
}
