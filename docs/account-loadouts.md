# 계정 저장: 로드아웃 (wave2a:account-save)

로그인한 **멤버**(커뮤니티 멤버 역할이 있는 계정, `requireCommunityMember`)가 로드아웃을 계정에 보관해 다른 기기에서도 불러오게 한다.
브라우저 저장(`localStorage`의 `volt-loadout-v1`)은 그대로 두고, 계정 저장은 그 위에 더한다. 장바구니·제작 목록·저장 경로는 아직 브라우저 저장만 쓴다.

## 운영 상태 — 마이그레이션 0020은 아직 운영 D1에 적용하지 않았다

- 파일: `migrations/0020_member_loadouts.sql` (테이블 `member_loadouts`, 멤버·함선·이름 고유 색인, `schema_migrations` 자기등록)
- 코드는 마이그레이션보다 **먼저** 배포될 수 있다. 테이블이 없으면:
  - `GET /api/me/loadouts` → `200 { available: false, code: "account_loadouts_unavailable", items: [] }` (브라우저 콘솔에 실패가 남지 않게 200)
  - 쓰기(`POST`/`PUT`/`DELETE`/가져오기) → `503 { code: "account_loadouts_unavailable", available: false }`
  - 화면은 계정 목록을 숨기고 브라우저 저장만 쓴다(안내 문구도 띄우지 않음).
- 적용은 소유자 승인 후 소유자가 직접 한다: `npx wrangler d1 execute <DB 이름> --remote --file migrations/0020_member_loadouts.sql`
  (로컬 확인은 `--local`). 적용하면 다음 요청부터 계정 저장이 켜진다. 별도 설정값은 없다.

## API (`functions/api/me/loadouts/`, 규칙은 `functions/_shared/member-loadouts.js`)

| 요청 | 하는 일 | 주요 응답 |
| --- | --- | --- |
| `GET /api/me/loadouts` | 내 로드아웃 목록(최근 수정순, 최대 50) | `{ available, account, limit, items: [{ id, name, ship, createdAt, updatedAt, payload }] }` |
| `POST /api/me/loadouts` | 저장. 같은 함선·같은 이름이면 덮어쓰기 | `{ created, item }`, 한도 초과 `409 code:"limit"` |
| `PUT /api/me/loadouts/:id` | 이름 변경(`name`) 또는 내용 덮어쓰기(`overrides`/`off`/`operation`) | `{ item }`, 이름 충돌 `409 code:"name_taken"` |
| `DELETE /api/me/loadouts/:id` | 삭제 | `{ deleted }` |
| `POST /api/me/loadouts/import` | 브라우저 로드아웃 가져오기(요청당 10개) | 목록 + `{ imported, duplicates, invalid, overLimit }` |

- **인증**: 기존 Discord 로그인 세션(`volt_user_session`)과 `requireCommunityMember`. 비로그인 401, 커뮤니티 멤버 역할이 없는 계정 403. 새 로그인은 만들지 않았다.
- **소유자**: `user_sub`는 세션에서만 정한다. 모든 수정·삭제 문장에 `AND user_sub = ?`를 넣고, 다른 멤버의 항목은 없는 것과 같이 404로 답한다.
- **CSRF**: 기존 `functions/_middleware.js`의 Origin/Sec-Fetch-Site 검사와 `Content-Type: application/json` 요구(415)를 그대로 쓴다.
- **속도 제한**: 기존 `enforceRateLimit`(D1 `security_limits`). 쓰기 분당 30회, 가져오기 10분에 10회. 조회는 `/api/me/preferences`처럼 제한 없음.
- **크기·형식**: 이름 1~40자(제어 문자 금지), 함선 id `[a-z0-9_]{1,80}`, 저장 내용(JSON) 16,384자 이하(DB CHECK로도 막음), 요청 본문 20,000자(가져오기 200,000자) 이하는 해석 전에 거부(413).
  `overrides`는 경로 → 부품 id 문자열, `off`/`operation.activeModules`는 경로 → `true`, `operation.power`는 0~1000 숫자. 그 밖의 값은 버린다.
  부품이 자리에 맞는지는 서버가 보지 않는다. 불러올 때 화면이 게임 자료로 다시 거른다(`calc.sanitizeOverrides`).
- **한도**: 멤버당 50개. INSERT 조건(`count(*) < 50`)으로 지키므로 동시에 보내도 넘지 않는다. 덮어쓰기는 한도에서도 허용.
- **CPU**: 목록 응답은 저장 때 검사한 `payload_json`을 다시 해석하지 않고 이어 붙인다.

## 화면 (`js/loadout-account.js`, 로드아웃 「저장·불러오기」 패널 아래)

- 손님: 지금과 같은 브라우저 저장 + "로그인하면 계정에 보관해 다른 기기에서도 불러올 수 있다"는 안내 한 줄. API를 부르지 않는다.
- 역할 없는 로그인 계정: 멤버 역할이 필요하다는 안내 한 줄.
- 멤버: 계정 목록(불러오기·이름 변경·삭제 확인), 「현재 구성을 계정에 저장」(위 이름 칸 공유), 브라우저에 저장본이 있으면 한 번만 쓰는 「이 브라우저의 로드아웃 N개를 계정으로 가져오기」.
  가져오기는 브라우저 사본을 지우지 않으며, 계정에 같은 함선·같은 이름이 있으면 계정 쪽을 유지한다. 가져온 계정은 `volt-loadout-account-import-v1`에 기록해 단추를 다시 띄우지 않는다.
- 서버가 `available: true`라고 답할 때만 계정 목록을 연다. 그 밖의 응답(미적용, 예상 밖 응답)은 브라우저 저장만 쓴다.

## 시험

- `tests/functions/member-loadouts.test.mjs`: 401/403, 저장·덮어쓰기·이름 변경·삭제, 다른 멤버 접근 404, 입력·크기 상한, 50개 한도, 가져오기, 테이블 없음, 속도 제한, 교차 사이트 차단, 405.
- `tests/smoke/wave2a-account-save.spec.js`: 손님 안내, 테이블 미적용 시 숨김, 멤버 흐름(모의 API), 한도 안내.

## 아직 하지 않은 것

- 장바구니·제작 목록·저장 경로의 계정 저장(같은 방식으로 `/api/me/<종류>` 추가 예정).
- 계정 로드아웃과의 「구성 비교」(비교 탭은 브라우저 저장본만 고른다).
- 계정 삭제·탈퇴 시 데이터 정리 절차(운영 정책 결정 필요).
