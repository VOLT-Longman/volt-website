// wave2b:builds — 빌드 모음 목록(GET, 누구나)·공개(POST, 커뮤니티 멤버). 규칙은 functions/_shared/shared-builds.js.
import { methodNotAllowed } from '../../_shared/http.js';
import { listBuilds, publishBuild } from '../../_shared/shared-builds.js';

export async function onRequest({ request, env }) {
  if (request.method === 'GET') return listBuilds(request, env);
  if (request.method === 'POST') return publishBuild(request, env);
  return methodNotAllowed();
}
