// wave2b:roster — 함대 보유 함선 집계(GET). 손님에게는 수만, 커뮤니티 멤버에게는 이름 공개를 고른 멤버 이름도 준다.
import { methodNotAllowed } from '../../_shared/http.js';
import { fleetRoster } from '../../_shared/fleet-roster.js';

export async function onRequest({ request, env }) {
  if (request.method === 'GET') return fleetRoster(request, env);
  return methodNotAllowed();
}
