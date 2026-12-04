// wave2a:account-save — 내 계정 로드아웃 목록(GET)·저장(POST). 규칙은 functions/_shared/member-loadouts.js.
import { methodNotAllowed } from '../../../_shared/http.js';
import { listLoadouts, saveLoadout } from '../../../_shared/member-loadouts.js';

export async function onRequest({ request, env }) {
  if (request.method === 'GET') return listLoadouts(request, env);
  if (request.method === 'POST') return saveLoadout(request, env);
  return methodNotAllowed();
}
