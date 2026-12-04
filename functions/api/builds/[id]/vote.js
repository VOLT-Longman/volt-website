// wave4:build-votes — 빌드 추천(POST)·추천 취소(DELETE), 커뮤니티 멤버만. 규칙은 functions/_shared/shared-builds.js.
import { methodNotAllowed } from '../../../_shared/http.js';
import { voteBuild } from '../../../_shared/shared-builds.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'POST') return voteBuild(request, env, params?.id, true);
  if (request.method === 'DELETE') return voteBuild(request, env, params?.id, false);
  return methodNotAllowed();
}
