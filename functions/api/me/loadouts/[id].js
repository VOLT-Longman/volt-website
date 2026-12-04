// wave2a:account-save — 내 계정 로드아웃 한 개의 이름 변경·덮어쓰기(PUT)·삭제(DELETE).
import { methodNotAllowed } from '../../../_shared/http.js';
import { deleteLoadout, updateLoadout } from '../../../_shared/member-loadouts.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'PUT') return updateLoadout(request, env, params?.id);
  if (request.method === 'DELETE') return deleteLoadout(request, env, params?.id);
  return methodNotAllowed();
}
