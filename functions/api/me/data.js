// 내 자료 정리: 종류별 수 보기(GET)·한 종류 모두 지우기(DELETE ?kind=). 규칙은 functions/_shared/member-data.js.
import { memberData } from '../../_shared/member-data.js';

export async function onRequest({ request, env }) {
  return memberData(request, env);
}
