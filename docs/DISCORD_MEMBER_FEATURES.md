# Discord 인증 기반 회원 기능

## 적용 범위

- 일정 RSVP: `/api/events/:id/rsvp`, `/api/me/rsvps`
- Discord 브리핑 전송: `/api/briefing/share`
- 사용자 선호 저장: `/api/me/preferences`
- 서버 권한 헬퍼: `functions/_shared/rbac.js`

## 필수 설정

1. D1 마이그레이션 적용

```bash
wrangler d1 execute <DB_NAME> --file ./migrations/0005_member_features.sql --remote
```

2. Cloudflare Pages 환경변수

- `DISCORD_OPERATION_WEBHOOK_URL` — 작전 브리핑을 보낼 Discord Webhook URL(Secret 권장)
- `ADMIN_DISCORD_ROLES` — **CMS 관리자 권한을 주는 변수다.** JSON 배열의 한글 역할명(예: `["대표이사","임원진"]`, 최대 16개)을 가진 Discord 로그인 사용자는 `/admin/` 에서 Discord 로그인으로 CMS 전체 쓰기 권한을 얻는다(`functions/_shared/auth.js` `getAdminDiscordRoles`·`getAdminIdentity`, `functions/api/admin/discord-login.js`). 비우거나 형식이 잘못되면 Discord 관리자 로그인은 꺼지고 비밀번호 로그인만 남는다. 넓은 역할(예: 함대원)을 넣으면 그 역할 전원이 관리자가 되므로 넣지 않는다.

## 역할 잃은 회원 (2026-12-07)

운영 방식은 "권장안(2번)": 역할을 잃은 것이 확인되면 공개 자료를 **가리고 지우지 않는다**.

- 기준: 로그인하거나 역할을 다시 확인할 때(기본 5분마다, 그 사람이 사이트를 쓸 때만) 커뮤니티 역할과 함대원 역할이 **모두** 없으면 `member_role_lapses`에 적는다. 서버를 나간 경우(Discord 404)도 같다. 하나라도 다시 확인되면 줄을 지운다. Discord 오류·토큰 만료로 확인하지 못하면 기록을 바꾸지 않는다.
- 가려지는 것(본인에게는 그대로 보임): 공유 빌드(목록·상세·인기·추천), 함대 보유 함선 집계와 이름, 작전 배치, 일정 참가 수, 빌드 댓글의 이름(댓글 글은 남고 이름은 운영진에게만).
- 자료는 지우지 않으므로 역할을 다시 받으면 모두 그대로 돌아온다.
- 한계: 봇이 없어 사이트에 다시 들어오지 않는 사람의 역할은 알 수 없다. 그런 사람의 자료는 마지막 확인 상태 그대로다.
- 본인 정리: 마이페이지 '내 자료'(`/api/me/data`)에서 로그인한 계정이면 역할이 없어도 종류별(보유 함선·작전 배치, 공유 빌드, 계정 로드아웃, 빌드 댓글, 내가 누른 추천, 참가 표시와 그 보관 사본, 계정에 저장한 격납고·무역플래너 설정)로 수를 보고 지울 수 있다. 빌드를 지우면 그 빌드의 추천·댓글도 함께 지워진다. 두 번 눌러야 지워진다. '모두 지우고 로그아웃'(`kind=all`)은 이 종류 전부와 역할 잃은 회원 기록, 이 계정의 로그인 기록을 한 번에 지운다(표 목록과 운영진 수동 절차는 `OPERATIONS_RUNBOOK.md` 9절, 방문자용 설명은 사이트 `/#privacy`).
- 규칙 코드: `functions/_shared/member-lapses.js`, `functions/_shared/member-data.js`. 표는 `migrations/0025_member_role_lapses.sql`. 표가 없으면 가리기만 꺼지고(예전과 같음) 내 자료 정리는 그대로 동작한다. 운영 D1에는 2026-12-08에 적용했다(적용 전 백업: `backup-20261208-before-0025.sql`).

## 주의

관리자 CMS 는 비밀번호(`ADMIN_PASSWORD`) 로그인과, `ADMIN_DISCORD_ROLES` 에 든 역할의 Discord 로그인을 모두 받는다. 이 변수를 바꾸는 것은 관리자 권한을 바꾸는 일이므로 운영 승인 후에만 수정한다.
