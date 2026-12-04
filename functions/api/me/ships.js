// wave2b:roster — 내 보유 함선 조회(GET)·목록 바꾸기(PUT)·한 척 더하기(POST)·빼기(DELETE ?ship=, 없으면 전부). 규칙은 functions/_shared/fleet-roster.js.
import { methodNotAllowed } from '../../_shared/http.js';
import { addMyShip, deleteMyShips, listMyShips, replaceMyShips } from '../../_shared/fleet-roster.js';

export async function onRequest({ request, env }) {
  if (request.method === 'GET') return listMyShips(request, env);
  if (request.method === 'PUT') return replaceMyShips(request, env);
  if (request.method === 'POST') return addMyShip(request, env);
  if (request.method === 'DELETE') return deleteMyShips(request, env);
  return methodNotAllowed();
}
