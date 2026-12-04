# 함대 보유 함선 · 작전 배치 (wave2b:roster)

멤버가 자기 보유 함선을 등록하고(내 보유 함선), 함대 전체를 함선별로 모아 보며(함대 보유 함선, `#fleet-ships`),
일정마다 가져갈 함선과 역할을 고르는 기능(작전 배치, 일정 설명을 펼치면 보임)이다.

## 데이터베이스

- 파일: `migrations/0021_fleet_roster.sql` (테이블 `member_ships`, `event_ship_assignments`, 일정 삭제 트리거, `schema_migrations` 자기등록)
- 운영 D1 적용은 소유자 승인 후 소유자가 직접 한다: `npx wrangler d1 execute <DB 이름> --remote --file migrations/0021_fleet_roster.sql`
- 적용 전 동작: 조회(`GET`)는 `200 { available: false, code: "fleet_roster_unavailable" }`, 쓰기는 `503` 같은 코드. 화면은 "준비 중" 한 줄만 두고, 일정의 작전 배치는 숨긴다.
- 저장하는 값: Discord 계정 식별자(sub), 함선 id, 수량(1~99), 짧은 메모(60자), 역할(30자), 이름 공개 선택, 표시 이름 사본.
  - `member_ships.display_name`은 이름 공개를 고른 동안만 저장한다. 숨김으로 바꾸면 지운다.
  - `event_ship_assignments.display_name`은 운영진이 배치를 짜는 데 쓰므로 늘 저장한다. 다른 멤버에게는 공개를 고른 경우만 보인다. 배치 저장 칸에 이 점을 안내한다.
  - 보유 함선 목록에서 빠진 함선(PUT 목록 바꾸기, DELETE ?ship=)의 작전 배치는 함께 지운다.

## 권한과 이름 공개

| 보는 사람 | 함대 집계 | 작전 배치 |
|---|---|---|
| 손님 · 커뮤니티 역할 없는 계정 | 함선별 보유 수 · 보유 멤버 수 | 배치 멤버 수 · 함선 수 |
| 커뮤니티 멤버 | + 이름 공개를 고른 멤버 이름 | + 함선별 · 역할별 요약, 공개 이름, 내 배치 편집 |
| 운영진(`ADMIN_DISCORD_ROLES` 역할) | (멤버와 같음) | + 그 일정의 배치 명단 전체 |

쓰기는 모두 `requireCommunityMember`(로그인 + 함대 Discord 커뮤니티 멤버 역할). 소유자는 세션에서만 정한다.

## API (규칙은 `functions/_shared/fleet-roster.js`)

| 요청 | 하는 일 | 응답 |
|---|---|---|
| `GET /api/me/ships` | 내 보유 함선(최대 100종) | `{ available, account, limit, showName, items: [{ ship, units, note, updatedAt }] }` |
| `PUT /api/me/ships` | `items` 목록 통째 바꾸기 그리고/또는 `showName` 바꾸기 | 목록, 100종 초과 `413 code:"limit"` |
| `POST /api/me/ships` | 한 척 더하기(같은 함선이면 수량 · 메모 바꾸기) | 목록, 상한 `409 code:"limit"` |
| `DELETE /api/me/ships?ship=<id>` | 한 척 빼기(그 함선의 작전 배치도 뺀다) | 목록 |
| `DELETE /api/me/ships` | 내 보유 함선과 모든 작전 배치 삭제 | 목록 + `cleared: true` |
| `GET /api/fleet/roster` | 함선별 집계(누구나) | `{ available, viewer, totals: { members, units, types }, items: [{ ship, owners, units, names? }] }` |
| `GET /api/events/:id/ships` | 일정의 배치 요약(누구나, 보는 사람에 따라 다름) | `{ available, found, viewer, totals, byShip?, mine?, assignments? }` |
| `PUT /api/events/:id/ships` | 내 배치 통째 바꾸기(내 보유 함선에서 최대 5척) | 요약, 보유하지 않은 함선 `422 code:"not_in_roster"` |
| `DELETE /api/events/:id/ships` | 내 배치 빼기 | 요약 |

- 쓰기 속도 제한: 멤버당 분당 30회. 본문 상한: 목록 16,000자, 그 밖 2,000자. `Content-Type: application/json`만 받는다.
- CMS에 없는 일정은 `GET`이 `found: false`(200)로 답한다(정적 예비 일정에서 콘솔 오류가 나지 않게).
- 함선 id는 형식(`a-z 0-9 _ -`, 80자)만 검사한다. 이름 · 제조사 · 역할은 화면이 함선DB 자료로 붙인다.

## 화면

- `js/fleet-core.js`(공용), `js/fleet-ships.js`(`#fleet-ships`), `js/event-deploy.js`(일정), `css/fleet-ships.css`. 모두 처음 쓸 때 받는다(`js/helper-common.js`).
- "내 함선 · 예산" 창(`js/journey-ui.js`)은 커뮤니티 멤버에게 "내 보유 함선" 묶음을 먼저 보여 준다.
- 시험: `tests/functions/fleet-roster.test.mjs`, `tests/smoke/wave2b-roster.spec.js`.
