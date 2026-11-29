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

## 주의

관리자 CMS 는 비밀번호(`ADMIN_PASSWORD`) 로그인과, `ADMIN_DISCORD_ROLES` 에 든 역할의 Discord 로그인을 모두 받는다. 이 변수를 바꾸는 것은 관리자 권한을 바꾸는 일이므로 운영 승인 후에만 수정한다.
