// wave2b:roster — 일정별 작전 배치. GET: 요약(손님은 수만), PUT: 내가 가져갈 함선 목록 바꾸기, DELETE: 내 배치 빼기.
import { methodNotAllowed } from '../../../_shared/http.js';
import { clearEventShips, eventShips, saveEventShips } from '../../../_shared/fleet-roster.js';

export async function onRequest({ request, env, params }) {
  if (request.method === 'GET') return eventShips(request, env, params.id);
  if (request.method === 'PUT') return saveEventShips(request, env, params.id);
  if (request.method === 'DELETE') return clearEventShips(request, env, params.id);
  return methodNotAllowed();
}
