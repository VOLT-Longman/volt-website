// wave5:build-comments — 댓글 한 개: 삭제(DELETE, 쓴 사람 또는 운영진)·숨김/숨김 해제(PUT { hidden }, 운영진). 규칙은 functions/_shared/build-comments.js.
import { methodNotAllowed } from '../../../../_shared/http.js';
import { changeComment } from '../../../../_shared/build-comments.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'DELETE' || request.method === 'PUT') return changeComment(request, env, params?.id, params?.cid);
  return methodNotAllowed();
}
