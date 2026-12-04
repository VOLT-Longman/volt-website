// wave2b:builds — 빌드 한 개: 상세(GET, 누구나 — 숨긴 빌드는 작성자만)·수정(PUT)·삭제(DELETE, 작성자 본인).
import { methodNotAllowed } from '../../_shared/http.js';
import { deleteBuild, getBuild, updateBuild } from '../../_shared/shared-builds.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'GET') return getBuild(request, env, params?.id);
  if (request.method === 'PUT') return updateBuild(request, env, params?.id);
  if (request.method === 'DELETE') return deleteBuild(request, env, params?.id);
  return methodNotAllowed();
}
