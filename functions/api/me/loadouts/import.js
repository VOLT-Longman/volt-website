// wave2a:account-save — 브라우저에 저장한 로드아웃을 계정으로 가져오기(POST). 브라우저 사본은 지우지 않는다.
import { methodNotAllowed } from '../../../_shared/http.js';
import { importLoadouts } from '../../../_shared/member-loadouts.js';

export async function onRequest({ request, env }) {
  if (request.method === 'POST') return importLoadouts(request, env);
  return methodNotAllowed();
}
