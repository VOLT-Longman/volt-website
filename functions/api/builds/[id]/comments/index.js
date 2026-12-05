// wave5:build-comments — 빌드 댓글 목록(GET, 누구나)·쓰기(POST, 커뮤니티 멤버). 규칙은 functions/_shared/build-comments.js.
import { methodNotAllowed } from '../../../../_shared/http.js';
import { listComments, postComment } from '../../../../_shared/build-comments.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'GET') return listComments(request, env, params?.id);
  if (request.method === 'POST') return postComment(request, env, params?.id);
  return methodNotAllowed();
}
