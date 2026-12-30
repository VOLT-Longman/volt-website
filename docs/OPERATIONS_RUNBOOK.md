# VOLT 운영 런북 — 배포 · D1 마이그레이션 · 롤백 · 체크리스트

이 문서는 **배포 파이프라인, D1 스키마 마이그레이션 적용/롤백, 운영 체크리스트**를 다룬다.
관리자 CMS 사용법(로그인·콘텐츠 작성)은 [`ADMIN_CMS_RUNBOOK.md`](./ADMIN_CMS_RUNBOOK.md),
함선 데이터 파이프라인은 [`ship-data-pipeline.md`](./ship-data-pipeline.md)를 참조한다.

2026-10-04 최신 Cloudflare 설정과 운영 D1 적용 상태는 [운영 설정 기록](CLOUDFLARE_CONFIGURATION.md)을 따른다. 아래 과거 실행 기록은 당시 상태다. 현재는 0013·0015 및 변경 이력이 준비됐고, Under Attack은 해제돼 공개 배포 검사를 직접 실행할 수 있다. 0014는 정리 대상이 없어 실행하지 않았다.

---

## 1. 배포 파이프라인

```text
1. 로컬에서 수정
2. 푸시 전 게이트 통과 (아래 2절)
3. GitHub main 브랜치에 반영
4. Cloudflare Pages 자동 배포 (빌드 명령 `node scripts/check-release-gate.mjs` 가 같은 커밋의 Smoke Tests 성공을 기다린 뒤 배포, functions/ 규칙 배포)
5. https://www.volt-fleet.com 확인 + node scripts/check-deploy-sync.mjs 로 캐시 동기화 점검
```

- `wrangler.toml`은 없다. 바인딩·시크릿은 Cloudflare Pages 대시보드에서 설정한다.
- CSS/JS/HTML 또는 `data/`(JSON·JS 데이터)를 바꾸면 `node scripts/update-cache-version.js YYYYMMDD-NN`으로 캐시 버전을 올린다.
  서비스 워커 캐시와 `/data/*` 1년 immutable 캐시 때문에 올리지 않은 변경은 재방문자에게 반영되지 않는다.
  CI(`scripts/check-cache-version.mjs`)가 main push·PR 에서 `js/`·`css/`·`data/`·`index.html`·`sw.js`·`guide/`·`admin/` 변경 시 버전 갱신을 강제한다.
  문서/테스트만 바꾼 커밋은 서빙 에셋이 없으므로 캐시 버전을 올리지 않는다.

### 2. 푸시 전 게이트 (필수)

```bash
npm run check           # 문법 + 로컬 링크 + Biome 린트
npm run test:functions  # Pages Functions 단위 테스트 (node --test)
npm test                # Playwright 스모크 + a11y + CSP
```

세 개 모두 통과해야 push한다. 참고 도구:

```bash
node scripts/check-css-duplicates.mjs   # CSS 중복 selector 진단(빌드 게이트 아님)
node scripts/check-deploy-sync.mjs      # 라이브 캐시 버전 == 저장소 sw.js CACHE_VERSION 점검
node scripts/check-live-smoke.mjs       # 배포 뒤 라이브 비로그인 GET 점검(읽기 전용, 요청 6번 · CI 에 묶지 않음)
```

#### 자동 시험과 라이브가 다른 점 (알고 있는 차이)

Playwright 스모크(`npm test`)는 라이브와 아래가 다르다. 시험이 녹색이어도 이 부분은 라이브에서 따로 봐야 한다.

- **서비스 워커를 막고 돈다.** `playwright.config.js` 의 `serviceWorkers: 'block'` — 등록된 워커가 캐시로 답하면 `page.route` 모의 응답을 건너뛰기 때문이다.
  실제 워커를 쓰는 시험은 `test.use({ serviceWorkers: 'allow' })` 로 따로 켠 파일뿐이다(2026-12-11 기준 1개). 캐시 버전 교체 · 오프라인 사본 · 이전 캐시 삭제는 대부분 단위 시험(`tests/functions/service-worker-cache.test.mjs`)과 배포 뒤 수동 확인(6절)에 기댄다.
- **도구 공개 스위치가 꺼진(문이 닫힌) 상태를 기본으로 흉내 낸다.** `tests/smoke/helpers.js` 의 `mockApi` 기본값은 "로그인한 계정 + `helperTools` · `starmap` 꺼짐"이고, `/api/tool-access` 도 `{ community: false, helpers: false }` 를 돌려준다.
  `mockApi(page, { loggedIn: false })` 로 비로그인을 흉내 내면 `communityTools` · `helperTools` · `starmap` 이 모두 `false` 다(옵션 `community: true` · `fleet: true` 로 켠 시험만 열린 상태를 본다).
  라이브는 지금 비로그인에게 `communityTools` · `helperTools` · `starmap` 이 모두 열려 있다(2026-12-11 `scripts/check-live-smoke.mjs` 로 확인). 그래서 "비로그인 방문자가 도구를 바로 여는" 라이브의 가장 흔한 길은 그 옵션을 켠 시험에서만 지나간다.
- **API 는 모두 모의 응답이다.** `scripts/dev-server.js` 는 정적 파일만 준다. D1 · KV · R2 · Discord 는 `tests/functions` 의 메모리 대역으로만 시험한다.
- Chromium 하나로만 돈다(Safari/iOS · Firefox 는 자동 시험이 없다).

---

## 3. D1 마이그레이션 대장

마이그레이션은 `migrations/NNNN_*.sql`에 순서대로 있으며, **운영 D1에 수동 적용**한다.
Cloudflare D1 `migrations` 프레임워크(자동 추적 테이블)를 쓰지 않으므로,
0009 이후에는 `schema_migrations`에 적용 번호가 기록된다. 운영자는 이 대장과 실제 컬럼·인덱스를 함께 확인한다(4절 참조).

| 파일 | 목적 | 방식 | 재실행 안전(멱등)? |
|---|---|---|:--:|
| `0001_admin_cms.sql` | notices/events/gallery 테이블 | `CREATE TABLE IF NOT EXISTS` | ✅ |
| `0002_seed_content.sql` | 공지 시드 | `INSERT OR IGNORE` | ✅ |
| `0003_ship_overrides.sql` | 함선 보정값 테이블 | `CREATE TABLE IF NOT EXISTS` | ✅ |
| `0004_partner_fleets.sql` | 협력함대 테이블 | `CREATE TABLE IF NOT EXISTS` | ✅ |
| `0005_member_features.sql` | RSVP · 사용자 선호도 | `CREATE TABLE IF NOT EXISTS` | ✅ |
| `0006_leadership_timeline.sql` | 임원진·연혁 테이블 + 시드 | `CREATE IF NOT EXISTS` + `INSERT OR IGNORE` | ✅ |
| `0007_people_partner_images.sql` | avatar_url · photo_url 컬럼 | `ALTER TABLE ADD COLUMN` | ❌ |
| `0008_notice_i18n.sql` | 공지 EN 컬럼(title/content/tag_en) | `ALTER TABLE ADD COLUMN` | ❌ |
| `0009_schema_migrations.sql` | 마이그레이션 적용 추적 테이블 + 0001~0009 백필 | `CREATE IF NOT EXISTS` + `INSERT OR IGNORE` | ✅ |
| `0010_ship_name_ko_hidden.sql` | ship_overrides에 name_ko · hidden 컬럼 | `ALTER TABLE ADD COLUMN` | ❌ |
| `0011_rsvp_user_index.sql` | event_rsvps(user_sub) 인덱스 | `CREATE INDEX IF NOT EXISTS` | ✅ |
| `0012_notice_date_format.sql` | 공지 날짜를 YYYY-MM-DD로 정규화 | 조건부 `UPDATE`(GLOB) | ✅ |
| `0013_atomic_security.sql` | 보안 제한·사용량·세션 테이블 | `CREATE TABLE IF NOT EXISTS` | ✅ |
| `0014_cleanup_orphan_event_rsvps.sql` | 삭제된 일정의 과거 참가 기록 백업 후 정리 | 조건부 `INSERT` + `DELETE` | ✅ |
| `0015_cms_history.sql` | 콘텐츠 시작 시점 스냅샷과 변경 이력 트리거 | `CREATE IF NOT EXISTS` + 조건부 `INSERT` | ✅ |
| `0016_cms_localization_actor.sql` | CMS 영어·작성자 이력·명확한 일정 날짜 보정 | `ALTER` + 트리거 교체 | ❌ |
| `0017_published_content_english.sql` | 원문 일치·영문 미입력 공개 콘텐츠 번역 | 조건부 `UPDATE` | ✅ |
| `0018_revoked_admin_sessions.sql` | 로그아웃한 관리자 세션 폐기 목록 (미적용이어도 서버가 첫 요청 때 자동 생성) | `CREATE IF NOT EXISTS` | ✅ |
| `0019_event_start_time.sql` | 일정 시작 시각 컬럼(`events.start_time`, 한국 시간 `HH:MM`) + 일정 변경 이력 트리거 교체 (미적용이어도 일정 저장·표시는 정상, 시각만 저장되지 않음) | `ALTER TABLE ADD COLUMN` + 트리거 교체 | ❌ |

> **핵심:** `ALTER TABLE ADD COLUMN`(0007·0008·0010)은 **재실행하면 `duplicate column name` 오류로 실패**한다.
> 이미 적용한 마이그레이션은 다시 실행하지 않는다. `CREATE IF NOT EXISTS`/`INSERT OR IGNORE`류는 재실행해도 무해하다.

**운영 D1 적용 현황 (2026-10-04 확인, 과거 실행 설명 포함)**

- `0012` **적용 완료.** 공지 15행 전부 `YYYY-MM-DD`이며 점 표기 0건임을 조회로 확인했다.
- 같은 작업에서 **중복 공지 3쌍을 삭제**했다 — 시드(`ann-003`·`ann-004`·`ann-005`)와 관리자가
  다시 작성한 동일 사건 공지가 함께 있었다. 관리자 생성본(`notice-*`)을 남겼다.
  ⚠ `0002_seed_content.sql`은 `INSERT OR IGNORE`라 **파일을 수동으로 재실행하면 이 3건이 되살아난다.**
  정상 운영에서는 `schema_migrations`에 `0002`가 기록돼 재실행되지 않는다.
- `ann-006`('공식 홈페이지 리뉴얼 오픈')의 비어 있던 날짜를 시드 원본값 `2026-05-15`로 복구했다.
  빈 날짜가 저장되던 원인(코드)은 `80e0ba3`·`762fe73`에서 제거했다.
- **확인 완료:** `0008`~`0011`의 컬럼·인덱스와 적용 대장을 2026-10-04에 조회했다. `0013`·`0015`도 운영 적용 완료다. 새 배포에서도 아래 조회로 적용 대장을 확인한다.
  ```sql
  SELECT id, applied_at FROM schema_migrations ORDER BY id;
  ```

`0014`는 과거에 삭제된 일정의 참가 기록을 한 번 정리하는 작업이다. 코드 배포나 main 푸시만으로는
운영 D1에 적용되지 않는다. 백업 후 `schema_migrations`에서 미적용임을 확인하고 아래 명령으로 적용한다.
현재 존재하는 일정의 참가 기록은 삭제하지 않는다.

이번 버전의 0014는 정리 대상 원본을 `event_rsvps_orphan_backup`에 먼저 저장한다. 운영 D1 전체 백업도 먼저 수행한다. 0015 적용, 이력 복구와 이미지 유지관리 절차는 [CMS 유지관리 문서](CMS_MAINTENANCE.md)를 참조한다.

```bash
npx wrangler d1 execute <DB_NAME> --remote --file=migrations/0014_cleanup_orphan_event_rsvps.sql
```

적용 후 `schema_migrations`에 `0014`가 기록되고, 아래 조회 결과가 0인지 확인한다.

```sql
SELECT COUNT(*) AS orphan_count FROM event_rsvps
WHERE NOT EXISTS (SELECT 1 FROM events WHERE events.id = event_rsvps.event_id);
```

### 4. 적용 절차

D1 데이터베이스 이름은 대시보드의 D1 인스턴스 이름(바인딩은 `DB`)이다. 아래 `<DB_NAME>`에 넣는다.

```bash
# (1) 반드시 먼저 백업 — 롤백 대비 (5절)
npx wrangler d1 export <DB_NAME> --remote --output=backup-$(date +%Y%m%d-%H%M).sql

# (2) 아직 적용하지 않은 마이그레이션만, 순서대로 적용
npx wrangler d1 execute <DB_NAME> --remote --file=migrations/0008_notice_i18n.sql

# (3) 반영 확인 (예: 새 컬럼 존재 여부)
npx wrangler d1 execute <DB_NAME> --remote --command "PRAGMA table_info(notices);"
```

**적용 상태 추적 (`schema_migrations` 테이블 — 0009 이후 도입):**

`0009_schema_migrations.sql`을 적용하면 D1 안에 적용 상태가 기록된다. 최초 1회 0009를 적용하면
0001~0009가 백필된다. **0009 이후의 모든 마이그레이션은 SQL 끝에서 자신의 id를 기록**한다.

```bash
# 지금까지 적용된 마이그레이션 조회
npx wrangler d1 execute <DB_NAME> --remote --command \
  "SELECT id, applied_at FROM schema_migrations ORDER BY id;"
```

```sql
-- 새 마이그레이션(예: 0010) SQL 맨 끝에 반드시 자기등록 한 줄을 넣는다.
INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0010', datetime('now'));
```

이 자기등록 규약은 `scripts/check-migrations.mjs`가 `npm run check`에서 강제한다
(0009 이후 파일이 자기 id를 기록하지 않으면 빌드 실패). `schema_migrations`에 이미 있는 id는
"적용됨"이므로, `ALTER ADD COLUMN`류(0007·0008)를 다시 실행하는 사고를 조회 한 번으로 예방한다.

---

## 5. 롤백 절차

### 5-1. 데이터 백업/복원 (모든 마이그레이션 공통, 가장 안전)

```bash
# 백업(적용 전 필수)
npx wrangler d1 export <DB_NAME> --remote --output=backup-YYYYMMDD-HHMM.sql

# 복원(문제 발생 시): 백업 SQL을 다시 실행
npx wrangler d1 execute <DB_NAME> --remote --file=backup-YYYYMMDD-HHMM.sql
```

### 5-2. 컬럼 추가 마이그레이션 되돌리기 (0007 · 0008)

D1(SQLite 3.35+)은 `DROP COLUMN`을 지원한다. 데이터 손실 없이 되돌리려면 **적용 전 백업 복원**이 원칙이고,
스키마만 되돌릴 때는 다음을 사용한다.

```sql
-- 0008 롤백 (공지 EN 컬럼 제거) — 해당 EN 입력값도 함께 삭제됨
ALTER TABLE notices DROP COLUMN title_en;
ALTER TABLE notices DROP COLUMN content_en;
ALTER TABLE notices DROP COLUMN tag_en;

-- 0007 롤백
ALTER TABLE leadership_members DROP COLUMN avatar_url;
ALTER TABLE partner_fleets DROP COLUMN photo_url;
```

- 0008을 되돌려도 **KO 공지(title/content/tag)와 기존 데이터는 그대로**다(EN은 nullable 추가였음).
- `CREATE TABLE`류(0001·0003~0006)는 되돌릴 일이 거의 없다. 굳이 제거하려면 `DROP TABLE <name>;`(데이터 삭제 주의).

### 5-2a. 0019 일정 시작 시각 — 수동 적용 절차

코드는 `start_time` 컬럼이 없어도 동작한다(일정 저장·목록·공개 표시 정상, 시작 시각만 저장되지 않고 빈 값으로 보임).
따라서 **코드 배포 → 0019 적용** 순서로 진행하면 되고, 적용 전까지 관리자가 넣은 시작 시각은 버려진다.
적용은 한 번만 한다(`ALTER TABLE ADD COLUMN`이라 다시 실행하면 `duplicate column name` 오류).

```bash
# (1) 이미 적용됐는지 확인 — 결과에 start_time 이 있으면 적용하지 않는다
npx wrangler d1 execute <DB_NAME> --remote --command "SELECT name FROM pragma_table_info('events') WHERE name = 'start_time';"

# (2) 백업(5-1) 후 적용
npx wrangler d1 execute <DB_NAME> --remote --file=migrations/0019_event_start_time.sql

# (3) 확인 — 컬럼과 적용 기록
npx wrangler d1 execute <DB_NAME> --remote --command "SELECT name FROM pragma_table_info('events') WHERE name = 'start_time';"
npx wrangler d1 execute <DB_NAME> --remote --command "SELECT id, applied_at FROM schema_migrations WHERE id = '0019';"
```

- 적용 후 확인: 관리자 화면에서 일정 하나에 시작 시각을 넣고 저장 → 다시 열었을 때 시각이 남아 있으면 정상.
- 되돌리기: `migrations/0016_cms_localization_actor.sql`의 `cms_history_events_create/update/delete` 트리거 3개를 먼저 다시 만들고(트리거가 `start_time`을 참조하므로 순서 중요),
  그다음 `ALTER TABLE events DROP COLUMN start_time;` 과 `DELETE FROM schema_migrations WHERE id = '0019';` 를 실행한다. 입력해 둔 시작 시각은 함께 삭제된다.

### 5-1a. 복구 수단 정리 (2026-12-11 기준 — 무엇이 있고 무엇이 없는가)

데이터를 되살릴 수 있는 길을 한곳에 적는다. **아래 가운데 "확인 필요"라고 적은 것은 이 저장소에서 시험하지 않았다.**

| 대상 | 복구 수단 | 상태 |
|---|---|---|
| D1 (공지·일정·회원 로드아웃·빌드·명단 등) | 수동 백업 SQL (5-1) | 가장 최근 수동 백업은 운영자 PC 의 `C:\VOLT\db-backups` 에 있다(마이그레이션 적용 직전에 뜬 것, 마지막 파일 `backup-20261208-before-0025.sql`). 정기 백업은 없다 — 그 뒤에 쌓인 글·회원 자료는 이 파일에 없다. |
| D1 | Cloudflare D1 Time Travel (시점 복원) | Cloudflare 가 제공하는 플랫폼 기능이다. **이 프로젝트에서 켜져 있는지, 며칠 전까지 되돌릴 수 있는지, 실제로 복원되는지는 확인·시험하지 않았다(확인 필요).** 대시보드(Workers & Pages → D1 → 해당 DB)와 `npx wrangler d1 time-travel info <DB_NAME>` 으로 먼저 확인하고, 복원 연습은 운영 DB 가 아닌 사본에서 한다. 확인한 날짜와 결과를 이 표에 적는다. |
| R2 갤러리 이미지 (`GALLERY_BUCKET`) | 없음 | **백업이 없다.** 버킷에서 지워지거나 덮어쓰면 되살릴 방법이 없다. D1 백업에는 이미지 주소만 있고 파일은 없다. 필요하면 운영자 PC 로 내려받아 두는 절차를 따로 정한다(미정). |
| 코드 · 게임 자료 파일 | Git (5-3) | 저장소에 모두 있다. |
| 환경변수 · 바인딩 | 대시보드 수동 기록 | 저장소에 없다(`docs/CLOUDFLARE_CONFIGURATION.md` 의 글 기록뿐). 비밀값은 어디에도 적지 않는다. |

- 수동 백업 파일은 회원 자료가 들어 있으므로 저장소에 넣지 않는다.
- 마이그레이션을 적용하지 않는 기간에도 백업이 낡지 않도록, 큰 운영 작업(대량 글 정리 · 권한 변경) 앞에는 5-1 의 백업을 한 번 뜬다.

### 5-3. 프런트/코드 롤백

- 배포 롤백은 Git: 문제 커밋 이전으로 되돌려 push하면 Cloudflare Pages가 재배포한다.
- 스키마와 코드는 **하위호환**으로 설계돼 있다(EN 컬럼 없어도 `mapNotice`가 빈 문자열 폴백). 즉 코드가 먼저 배포돼도
  마이그레이션 전까지 EN은 빈 값으로 안전하게 동작한다. **코드 배포 → 마이그레이션 적용** 순서가 안전하다.

---

## 6. 배포 후 Admin/운영 스모크 체크리스트

마이그레이션·배포 후 라이브에서 확인한다(관리자 상세 사용법은 `ADMIN_CMS_RUNBOOK.md`).

```text
□ node scripts/check-live-smoke.mjs 모두 통과 (비로그인 GET 6번: 캐시 버전 · /auth/me · AI 상태 · /data/ai 잠금 401 · 보안 헤더)
□ /admin/ 로그인 성공 (ADMIN_PASSWORD)
□ 탭 이동(공지/일정/갤러리/협력함대/임원진/연혁/함선DB) 정상
□ 공지: KO 작성·저장·수정, EN 필드 입력·저장·재조회(값 유지)
□ 공지 미리보기(KO/EN) + EN 비었을 때 "한국어 fallback" 표시
□ 저장 성공/실패 메시지, 미저장 이탈 경고(dirty) 동작
□ 이미지 업로드(갤러리) 성공 + 미리보기
□ 동시 저장 충돌(409) 시 작성 내용 유지
□ 공개 사이트: 공지 카드/모달(EN 모드에서 EN 표시, 미입력은 KO fallback)
□ 공개 API 장애 시 정적 데이터 폴백(임원진/연혁/공지 등)
□ 라이브 ?v= 캐시 버전 == sw.js CACHE_VERSION (check-deploy-sync)
□ 이전 Pages 배포 삭제 + *.volt-ceo.pages.dev 가 Cloudflare Access 뒤에 있는지 확인 (아래 6-1)
```

### 6-1. 이전 배포 정리 · 미리보기 주소 보호 (릴리스마다, 감사 P1-1)

Cloudflare Pages 는 배포마다 고유 주소(`<hash>.volt-ceo.pages.dev`)를 남기고, 그 주소는 **당시 코드 그대로**(이미 고친 취약점 포함) 계속 응답한다.
미들웨어가 `*.volt-ceo.pages.dev` 에 `X-Robots-Tag: noindex` 를 붙이지만 접근 자체는 막지 못한다.

1. 새 배포가 운영(`https://www.volt-fleet.com`)에 반영되고 6절 체크리스트를 통과하면, Pages 대시보드 → `volt-ceo` → Deployments 에서
   **현재 운영 배포를 제외한 이전 배포를 삭제**한다(롤백 대비로 직전 1개만 남기려면 다음 릴리스 때 함께 지운다).
2. Zero Trust → Access → Applications 에 `*.volt-ceo.pages.dev` (미리보기·배포별 주소)를 보호하는 Self-hosted 애플리케이션이 있는지 확인한다.
   없으면 만든다(정책: 운영자 계정만 허용). 운영 도메인 `www.volt-fleet.com` 은 Access 대상이 아니다.
   `check-deploy-sync`·`check-pages-deployment` 가 확인하는 `volt-ceo.pages.dev/.well-known/volt-release` 는 운영 도메인으로 리다이렉트하는 HEAD 요청이므로,
   Access 를 켠 뒤에도 Deploy Verify 가 통과하는지 한 번 확인한다.

---

## 7. 데이터 파이프라인 (함선 DB / 가격 / EN)

공개 ShipDB 는 게임 파일(게임 캐시 + 한국어 패치)에서 재생성한다. 소유자 결정(2026-11-18)으로 다른 팬 사이트의 데이터·API 는 쓰지 않으며, 예전 외부 동기화 스크립트·보관 자료·관리자 미리보기 기능은 2026-12-03에 저장소에서 삭제했다.

```bash
npm run shipdb:canonical:build        # canonical·localization·taxonomy·manifest 재생성
```

공개 화물량은 일반 화물칸 기준이고 광석 저장량을 포함하지 않는다.

UEX 가격 재조회는 브라우저의 30분 캐시를 건너뛰며, 서버는 같은 가격 요청의 원본 조회를 최대 1분 간격으로 제한한다. 최신성은 선택 매수·매도 중 오래된 보고 시각으로 판정하며, 미확인·미래 시각도 경고한다. 예상 수익은 화물칸·구매처의 보고된 재고·예산 범위로 계산하고(예산을 비우면 제한 없음), 미보고 수량은 제한으로 추정하지 않는다. 판매처가 받아 주는 양은 자료에 없어 계산에 쓰지 않는다. 수익표의 직접 입력 수량은 유지하되 보고된 재고를 넘으면 이론 수익 안내를 표시한다.

- 3.5-B에서 레거시 재생성 경로(`sync-rsi-ship-matrix`·`sync-ship-prices`·`normalize-ship-database`·`build-ship-database`·`build-ship-en`)·`data/ship-en.js`와
  SC Wiki 가격 데이터(`data/ship-prices-usd.json`)를 **물리 삭제**했다. 다시 만들지 않는다(계약 테스트가 부재를 강제).
- 함선DB는 **canonical 계층이 유일 사실원**이다. `data/volt-data.js`의 ships 배열과 `data/ship-en.js`는 삭제됐고,
  표시명·공식 URL은 `data/canonical/presentation-ships.json`, KO 설명·역할명은 localization 계층이 소유한다.
  KO/EN 표시 모두 canonical·presentation·localization에서 직접 나온다(레거시 수기 값 없음).
- 운영 중 함선 수정은 관리자 함선DB 탭(D1 `ship_overrides`)에서만 한다. **현재 반영되는 필드는
  `name`·`name_ko`·`hidden` 3개뿐**이다 — 사양·분류·설명(`role`·`size`·`crew`·`cargo`·`price_usd`·`tags` 등)은
  canonical이 소유하므로 API가 거부한다(`CANONICAL_OVERRIDE_FIELDS`). D1에 남은 해당 컬럼은 읽지도 쓰지도 않는
  정지 데이터이며, 물리 삭제는 백업·복구 리허설 확인 후 별도 마이그레이션으로만 진행한다.

---

## 7-2. VOLT AI 운영 (함대원 전용 조회 어시스턴트, 계약 v2)

구조: `#ai 화면 → POST /api/ai/chat`(단일 관문) → 함대원 역할 확인 → 분당 제한 → 이름 찾기 →
조회 도구(게임 자료·UEX·사이트 자료, 최대 3개) → 답 블록 + 출처 + 자료 시각 → (모델이 켜져 있을 때만) 짧은 설명.
숫자는 조회 도구만 만든다. 모델은 "어떤 조회를 할지"와 "짧은 설명"만 맡고, 설명에 조회 결과에 없는 숫자가 있으면 서버가 버린다.
대화 원문은 저장하지도 기록하지도 않는다(도구 종류·답 유형·오류 수만 익명으로 센다).
자세한 설계는 `docs/volt-ai.md`, 자료 파일은 `docs/volt-ai-data.md`.

### 누가 쓸 수 있나

- **함대원 역할이 있는 계정만** 쓴다(`requireFleetMember`, 역할 ID는 `DISCORD_FLEET_ROLE_ID`). `/data/ai/*` 자료 파일과 같은 기준이다.
  도우미 도구 공개 스위치(`FLEET_TOOLS_REQUIRE_MEMBERSHIP`, `COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP`)를 공개로 두어도 바뀌지 않는다.
- 응답: 로그인 안 함 401, 함대원 역할 없음 403(다른 Discord 역할만 있거나 역할을 잃은 회원 포함), 함대원 역할 ID가 비어 있음 503, Discord 확인 실패 503(잠시 후 다시 시도).
- 역할 확인 결과는 최대 5초 동안만 다시 쓴다. 함대원 역할을 잃으면 길어도 5초 뒤 질문부터 403이다.
- 화면은 `/auth/me`의 `features.fleetMember`로 함대원인지 판단한다(`helperTools`와 다른 값이다).
- `GET /api/ai/chat`은 공개 상태 조회다(`enabled`, `mode`, `dailyLimit`만 준다).

### 활성화 절차 (운영자 1회)

1. 자료 기반 답변(기본)은 AI 바인딩 없이 운영한다. `VOLT_AI_ENABLED=true`를 설정하고 재배포한다.
2. 모델 설명은 **기본으로 꺼져 있다.** 켜려면 Workers **Free** 요금제를 확인한 뒤 Pages 운영 환경에 Workers AI 바인딩 `AI`를 추가하고 `VOLT_AI_GENERATIVE_ENABLED=true`로 재배포한다. Paid 업그레이드·AI Gateway 결제 연결은 하지 않는다. 바인딩이 있어도 이 값을 `true`로 적지 않으면 모델은 호출하지 않는다. 모델이 꺼져 있어도 모든 조회는 그대로 동작한다.

| 변수 | 기본값 | 의미 |
|---|---|---|
| `VOLT_AI_ENABLED` | (없음=꺼짐) | `true`일 때만 동작 — **최종 킬 스위치** |
| `VOLT_AI_GENERATIVE_ENABLED` | (없음=꺼짐) | 모델(조회 계획·짧은 설명) 스위치. `AI` 바인딩도 있어야 한다 |
| `VOLT_AI_MODEL` | `@cf/openai/gpt-oss-120b` | 큰 모델. 하루 뉴런 예산의 60%까지 쓴다 |
| `VOLT_AI_MODEL_FALLBACK` | `@cf/openai/gpt-oss-20b` | 작은 모델. 큰 모델이 한 번 실패했거나 예산의 60%를 넘으면 쓴다 |
| `VOLT_AI_DAILY_NEURON_BUDGET` | 6000 | 어시스턴트가 하루(UTC)에 쓸 뉴런 상한. 계정 전체 무료 할당(하루 10,000)을 다른 앱과 나눠 쓴다 |
| `VOLT_AI_PRIMARY_BUDGET_PERCENT` | 60 | 이 비율까지 큰 모델 |
| `VOLT_AI_FALLBACK_BUDGET_PERCENT` | 90 | 이 비율까지 작은 모델, 넘으면 다음 UTC 자정까지 자료 답변만 |
| `VOLT_AI_MODEL_TIMEOUT_MS` | 8000 (최대 20000) | 모델 호출 한 번의 대기 시간. 질문 시작 22초 뒤에는 새 모델 호출을 시작하지 않는다 |
| `VOLT_AI_MAX_OUTPUT_TOKENS` | 600 (최대 1200) | 모델 출력 상한. 실제 요청은 계획 400, 설명 350 |
| `VOLT_AI_EXPLAIN` | `always` | 설명을 붙일 때: `always`(성공한 조회마다) · `planned`(모델이 계획한 답만) · `off` |
| `VOLT_AI_REASONING_EFFORT` | `low` | 모델에 보내는 추론 강도(`low`·`medium`·`high`, 빈 값이면 보내지 않음) |
| `VOLT_AI_DAILY_REQUEST_LIMIT` | 200 | 사이트 전체 하루 질문 상한 |
| `VOLT_AI_USER_DAILY_LIMIT` | 40 | 함대원 1명의 하루 질문 상한(UTC). 공용 한도보다 먼저 확인해 한 사람이 공용 한도를 다 쓰지 못하게 한다. 예전 이름 `VOLT_AI_PER_USER_DAILY_LIMIT`도 새 이름이 없을 때 그대로 읽는다(둘 다 있으면 새 이름이 우선) |
| `VOLT_AI_MAX_INPUT_CHARS` | 500 (최대 2000) | 질문 길이 상한 |
| `VOLT_AI_COST_CAP` | 3000 | 하루 추정 비용 보호 장치(₩, 근사) — 넘으면 429 |
| `VOLT_AI_COST_CAP_MONTHLY` | 30000 | 한 달 추정 비용 보호 장치(₩, 근사) |
| `VOLT_AI_EST_COST_PER_REQ_KRW` | 3 | 질문 하나의 추정 비용(근사). 모델이 꺼져 있으면 0으로 센다 |
| `VOLT_AI_STATE_SECRET` | (없음) | 대화 기억 토큰 서명 키. 없으면 `DISCORD_SESSION_SECRET`을 쓴다 |
| `VOLT_AI_ITEM_PRICE_FETCH` | `parts` | 답변 뒤에 미리 받아 둘 UEX 품목 가격표: `parts`(함선 부품만) · `all`(개인 장비까지) · `off`(새로 받지 않음) |

분당 제한(계정당 8회)은 코드에 고정되어 있다.

3. `/api/ai/chat` GET에서 `enabled:true`를 확인한다. 모델이 꺼져 있으면 `mode:"data"`, 켜져 있으면 `mode:"assisted"`다. GET의 mode는 설정 상태일 뿐이므로, 모델을 켰다면 실제 질문에서 설명(`prose`)이 붙는지도 확인한다. 함대원 계정으로 로그인해 함선·무역·임무·채광·제작·장비·일정·공지를 질문한다. 답의 언어는 화면 언어를 따른다.
4. 이어 묻기("그럼 2인")는 이전 답의 기억 토큰(`state`: ID·선택값·숫자만 담고 서명됨)과 최근 질문 최대 3개를 브라우저 메모리에서 함께 보내서 처리한다. 서버에는 저장하지 않는다. 새 대화·새로고침으로 지워진다. 이미지·음성 입력은 지원하지 않는다.

### 운영 규칙

- **하루 한도에 세는 것:** 실제 조회나 모델 호출을 하는 질문만 함대원 한도(40)와 사이트 한도(200)에 센다. 이용 안내, 인사, 정해진 거절 문구, "자료에 없음", 게임과 무관한 질문에 대한 한 줄 답은 세지 않는다(분당 8회 제한만 적용). 모델을 켰더라도 모델을 부를 수 없는 상태(바인딩 없음, 뉴런 예산 소진, 뉴런 기록을 읽지 못함)에서는 이 답들이 그대로 무료다.
- **모델 사용량은 뉴런으로 센다.** D1 `security_ai_neurons` 표에 UTC 하루 한 줄(`milli` = 천분의 1 뉴런, `calls` = 모델 호출 수; 마이그레이션 0026, 없으면 첫 사용 때 만들어진다). 호출 전에 추정치를 예약하고 끝나면 실제 값으로 고친다. 실패·시간 초과한 호출의 예약은 돌려주지 않는다. 예산의 60%까지 큰 모델, 90%까지 작은 모델, 그 뒤와 기록을 읽지 못할 때는 자료 답변만 한다.
- 답 하나에 모델 호출은 최대 2번(계획 1 + 설명 1)이고, 큰 모델이 실패하면 작은 모델로 한 번만 다시 해서 실제 호출은 최대 3번이다. 모델 입력은 호출당 12,000바이트까지다.
- 하루 뉴런 예산 6,000은 계정 무료 할당 10,000 뉴런/일 안에서 잡은 값이다. 실제 청구가 없다는 보장은 **계정이 Free 요금제**라는 데 달려 있다. 공급자 한도가 먼저 끝나면 자료 답변으로 바뀐다. 공식 요금: https://developers.cloudflare.com/workers-ai/platform/pricing/
- **모델로 보내는 것:** 이번 질문, 같은 대화의 이전 질문 최대 3개(각 200자까지), 이름 후보와 조회 결과. 계정 식별자·인증 쿠키·CMS 비공개 값은 보내지 않는다. 아무것도 저장하지 않는다. 화면에서 전송 사실을 안내한다. 모델 한도·오류·긴 입력·검증 실패 때에도 출처가 붙은 자료 답변은 그대로 나간다.
- 질문 수·추정 비용 한도는 D1에서 원자적으로 예약한다. KV는 참고용 집계다. 스위치를 끄는 것도 변수 변경 후 재배포가 필요하다.
- 하루 카운터는 **UTC 자정(한국시간 오전 9시)**에 초기화된다.
- 모델 설명(`prose`, 예전 이름 `aiNote`도 같이 실린다)은 보조 설명이다. 조회 결과에 없는 숫자(소수·한 자리 포함)가 있으면 서버가 버린다. "구백만"처럼 한글로 쓴 숫자에 단위가 붙은 문장도 버린다.
- UEX 가격은 **최근 3일 안에 보고된 행만** 비교·추천에 쓴다. 더 오래된 보고는 "참고용"으로 따로 표시하거나 뺀다. 전부 오래됐으면 가격을 만들지 않고 그렇게 알린다. UEX를 읽을 수 없으면 "자료를 불러올 수 없음"을 알린다 — 정상 동작이다.
- 게임 자료에 값이 없으면 0이 아니라 "게임 자료에 없음"으로 답한다.
- **사용량 확인:**
  - 질문 수·추정 비용(실제 한도): D1 `security_ai_usage`. 계정별 하루·분당 카운터: D1 `security_limits`(`ai_user_day:*`, `ai_rl:*`).
  - 모델 사용량: D1 `security_ai_neurons`.
  - KV(참고용, 실패해도 답에는 영향 없음): `ai_usage:d:YYYYMMDD`(count·cost, 그리고 그 안의 `outcome`·`mode` 집계), `ai_usage:m:YYYYMM`(cost), `ai_stats:tool:<종류>:YYYYMM`(도구별), `ai_stats:err:YYYYMM`(오류), `ai_usage:free:YYYYMMDD`(한도에 세지 않는 답의 유형별 수).
  - KV 쓰기 수: 한도에 세는 답 하나에 3번(하루 최대 200 × 3 = 600). 한도에 세지 않는 답은 **사이트 전체 하루 100번까지만** 쓴다(D1 `security_limits`의 `ai_free_tally:YYYYMMDD`가 센다). 합쳐서 최대 700번으로 KV 무료 쓰기 1,000회/일 아래다. `ai_usage:free`의 합이 100이면 그날 그 뒤의 무료 답은 집계되지 않은 것이다.
- 프롬프트 주입 방어: 이름과 도구 인자는 서버가 자료 색인과 다시 대조한 것만 쓴다. 모델 출력은 조회 계획(검증 후 실행)과 표시용 설명일 뿐이다.

## 8. 장애 대응 요약

- **브라우저 캐시:** 공개 HTML은 경로별 오프라인 사본만 보관하므로 공지·추적 쿼리가 같은 화면 사본을 계속 늘리지 않는다. 일반 정적 파일의 런타임 캐시는 버전당 최대 80개이며 설치 시 보관하는 기본 파일과 분리한다. 이전 VOLT 캐시만 정리하고 다른 앱의 캐시는 건드리지 않는다. API·인증·관리자·canonical·Range 요청은 SW를 우회한다. 오류·리다이렉트 HTML은 정상 사본을 덮어쓰지 않으며, 저장 공간 오류도 정상 네트워크 응답에 영향을 주지 않는다.
- **공개 API(D1) 장애:** 임원진·연혁·공지 등은 `data/volt-data.js`의 동일 키를 폴백/시드로 사용해
  D1이 비어도 정적 데이터로 렌더된다.
- **canonical 로드/검증 실패:** 함선DB에는 폴백이 **없다**(레거시 목록을 섞어 보여주지 않는다).
  manifest SHA-256 검증에 실패하면 함선 목록은 비고 오류·재시도만 표시된다 — 잘못된 사양을 보여주는 것보다
  안전하다. 초기화 자체는 계속되므로 공지·임원진 등 나머지 섹션은 정상 렌더된다.
- **UEX API 장애/지연:** 무역플래너는 타임아웃(10s)·error/stale 상태로 안전 처리(페이지 전체 중단 없음).
- **관리자 시크릿 미설정:** `ADMIN_SESSION_SECRET`/`DISCORD_*` 미설정 시 로그인은 **안전하게 실패**한다(무단 접근 아님).
- **배포 미반영 의심:** `node scripts/check-deploy-sync.mjs`로 라이브 캐시 버전과 저장소 `sw.js`를 대조한다.

### 8-1. 서버 보안 동작 (2026-11 감사 반영) — 장애로 오인하지 않을 것

- **저장소 전용 경로는 404:** 빌드 출력이 저장소 루트라서 `functions/_middleware.js` 가 `/docs`·`/tests`·`/scripts`·`/migrations`·`/functions`·`/.github`·`/tools`·`/data/external` 등과
  `package.json`·루트 `*.md` 같은 파일을 사이트 도메인에서 404 로 막는다. 사이트 자체는 이 경로를 요청하지 않는다. 문서 링크를 공개 페이지에 걸지 않는다.
- **교차 사이트 상태 변경 요청 거부:** `/api/*`·`/auth/*` 의 POST/PUT/PATCH/DELETE 는 `Sec-Fetch-Site: cross-site` 이거나 `Origin` 이 사이트 origin 과 다르면 403
  (`Cross-site request rejected`). 다른 사이트 링크로 `/auth/logout` 을 열면 로그아웃하지 않고 `/` 로 보낸다. 두 헤더가 없는 서버 도구 요청은 그대로 통과한다.
- **JSON 본문은 `Content-Type: application/json` 필수:** `readJson` 은 다른 형식(폼·`text/plain`)의 본문을 읽지 않는다(빈 본문으로 취급해 엔드포인트별 400·401·422 등으로 거절). 스크립트·curl 로 API 를 호출할 때 헤더를 붙인다.
- **관리자 비밀번호 로그인 잠금:** IP별 잠금(15분 5회, IPv6 는 /64 단위)에 더해, 전체 실패가 **15분에 30회**를 넘으면 모든 IP 의 비밀번호 로그인을 15분간 잠근다(D1 `security_limits`, 키 `login_fail_global`).
  이 전체 한도는 **한 번도 비밀번호로 로그인한 적 없는 브라우저끼리만** 나눠 쓴다(2026-12). 비밀번호 로그인에 성공한 브라우저는 서명된 표시 쿠키(`__Host-volt_admin_device`, 180일)를 받고,
  다음부터는 전체 한도 대신 그 쿠키만의 한도(15분 5회)로 센다 — 외부인이 전체 한도를 일부러 채워도 전에 로그인한 운영진 브라우저는 함께 잠기지 않는다. 표시 쿠키는 권한이 아니다(비밀번호와 IP별 잠금은 그대로).
  `ADMIN_PASSWORD` 나 `ADMIN_SESSION_SECRET` 을 바꾸면 예전 표시 쿠키는 모두 무효가 된다. 새 브라우저에서 처음 로그인할 때는 분산 대입 공격 중 잠길 수 있으므로,
  급하면 Discord 역할 로그인(`/api/admin/discord-login`, 이 잠금과 무관)을 쓰거나 15분 뒤 다시 시도한다.
- **처리 중 예외(500) 기록:** `functions/_middleware.js` 가 예상하지 못한 예외를 잡아 Cloudflare 로그에 `{"event":"unhandled_exception", method, route, name, message, stack}` 한 줄을 남긴다(쿼리·쿠키·본문·IP 는 남기지 않는다).
  `/api/*`·`/auth/*` 는 `{"error":"Internal server error"}` JSON 500, 그 밖의 경로는 캐시되지 않는 짧은 안내문 500 으로 답한다. 로그에서 `unhandled_exception` 으로 찾는다. D1 에는 저장하지 않는다.
- **API 응답 기본 헤더:** `/api/*`·`/auth/*` 응답에 빠져 있을 때만 `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`(리다이렉트 제외), JSON 이면 `Cache-Control: no-store` 를 채운다. 엔드포인트가 정한 캐시 헤더는 바꾸지 않는다.
- **로그아웃은 POST:** 화면의 로그아웃은 `POST /auth/logout` 으로 보낸다(다른 사이트에서는 보낼 수 없다). `GET /auth/logout` 은 예전에 캐시된 화면과 스크립트가 꺼진 브라우저용으로 남겨 두었다.
- **세션 쿠키 이름:** `__Host-volt_user_session`·`__Host-volt_admin_session` 으로 발급한다. 이전 이름(`volt_user_session`·`volt_admin_session`)의 쿠키도 만료(7일·8시간)까지 인정하고, 로그아웃은 두 이름을 모두 지운다.
- **보안 제보 안내:** `/.well-known/security.txt` (연락처는 공개 Discord 초대 주소). `Expires` 날짜(현재 2027-11-30)가 지나기 전에 갱신한다.
- **VOLT AI 사용자별 한도:** 함대원 1명당 하루 `VOLT_AI_USER_DAILY_LIMIT`(기본 40, 예전 이름 `VOLT_AI_PER_USER_DAILY_LIMIT`도 읽음)회. 초과 시 429 — 공용 일일 한도(200)와 별개다.
- **공지 경량 응답:** `GET /api/notices?fields=summary` 는 같은 목록에서 본문(`content`·`contentEn`)만 뺀다. 본문이 필요한 화면(공지 읽기 창·첫 화면 공지)은 쿼리 없이 전체 목록을 쓴다.

---

## 9. 개인정보 안내 · 멤버 자료 삭제 요청 (2026-12-11)

사이트의 개인정보 안내는 정책 화면 아래 칸(`/#privacy`, `index.html` 의 `#privacy`, 글은 `js/i18n.js` 의 `privacy.*`)이다.
**코드가 실제로 하는 일만 적는다.** 저장 항목·보관 기간·삭제 범위·외부 전송이 바뀌는 변경을 낼 때는 그 칸과 "최종 업데이트" 날짜, 아래 표를 함께 고친다.

**Cloudflare 가 넣는 것(2026-12-23 라이브 확인).** 저장소 코드에는 없지만 Cloudflare 대시보드 설정 때문에 라이브 페이지에 붙는 것이 있다: 방문 통계 태그 2개(`static.cloudflareinsights.com/beacon.min.js`, 토큰이 서로 다름), 봇 확인(JS Detections) 스크립트(`/cdn-cgi/challenge-platform/scripts/jsd/main.js` 를 부르는 인라인 스크립트 — 사이트 CSP 가 인라인을 막아 콘솔 오류가 난다), 미리 받기 설정(`Speculation-Rules: "/cdn-cgi/speculation"` 응답 헤더). 그날 로그인하지 않고 연 브라우저에는 쿠키가 하나도 없었다. 안내문의 `privacy.guest3` · `privacy.where4` 는 이 관찰을 그대로 적은 것이므로, 대시보드에서 Web Analytics · Bot 설정 · Speed Brain 을 바꾸면 라이브를 다시 열어 보고 안내문과 날짜를 함께 고친다.

### 9-0. 별도 인사 전용 데이터베이스 (2026-12-30)

| 저장소 | 항목 | 보관·삭제 | 접근 |
|---|---|---|---|
| VOLT 운영포털 HR D1 | RSI 핸들, 선택 Discord ID/소속, 접수 출처, 신청·활동 상태, 변경 시각, 가명 처리자 참조 | 인사 업무에 필요한 동안, 요청에 따른 별도 확인·처리. 자동 삭제 없음. 마이페이지 삭제 범위에 포함되지 않음. | HR 조회 역할, 쓰기는 검증된 HR전략실 역할 |

Google Forms, RSI, Discord 역할의 자동 수집·변경 없음. HR 담당자는 개인정보의 필요성 및 삭제 요청을 검토하고, 권한 확인 후 전용 DB에서 정확한 대상만 별도 처리한다. 운영 초기에는 실제 신청자·함대원 자료 자동 수집을 금지한다.

### 9-1. 계정 번호(`user_sub` = Discord ID)가 들어가는 곳

| 표 | 무엇 | 자동 정리 | 본인이 지우는 길 (`/api/me/data`) |
| --- | --- | --- | --- |
| `security_sessions` | 로그인 기록(암호화한 Discord 토큰, 역할 번호) | 로그아웃 때 그 기록, 만료(최대 7일) 뒤 정리 | `kind=all` (이 계정의 모든 로그인) |
| `member_role_lapses` | 역할 없음이 확인된 계정과 날짜 | 역할을 되찾으면 삭제 | `kind=all` |
| `user_preferences` | 격납고·무역플래너 설정 | 없음 | `kind=preferences` |
| `member_loadouts` | 계정 로드아웃 | 없음 | `kind=loadouts` |
| `member_ships`, `event_ship_assignments` | 보유 함선, 작전 배치(표시 이름 사본) | 일정이 지워지면 그 일정의 배치 | `kind=ships` |
| `shared_builds` | 공유 빌드(이름 표시를 고르면 이름) | 없음 | `kind=builds` (그 빌드에 달린 추천·댓글도 트리거로 삭제) |
| `build_votes` | 내가 누른 추천 | 빌드가 지워지면 삭제 | `kind=votes` |
| `build_comments` | 댓글(이름 표시를 고르면 이름) | 빌드가 지워지면 삭제 | `kind=comments` |
| `event_rsvps` | 일정 참가 표시(표시 이름) | 일정이 지워지면 삭제 | `kind=rsvps` |
| `event_rsvps_orphan_backup` | 지워진 일정의 참가 표시 보관 사본(0014) | 없음 | `kind=rsvps` |
| `security_limits` | 요청 횟수 기록(키에 계정 번호 또는 IP) | 제한 시간(길어야 하루) 뒤 정리 | 지울 수 없음(한도를 되돌리는 길이 되므로) |

- 계정 표는 따로 없다. `kind=all` 이 "내 계정 자료 전부 삭제"이며, 마이페이지 '내 자료'의 **모두 지우고 로그아웃** 단추가 이것을 부른다(두 번 눌러야 보낸다).
- 사이트 밖에 남는 것: 무역 브리핑을 Discord 로 보낸 글(표시 이름·Discord ID 포함)은 Discord 채널에 남는다. 운영진이 그 메시지를 Discord 에서 직접 지운다.
- 운영진 본인의 CMS 수정 기록(`cms_history.actor`)은 멤버 자료가 아니라 운영 기록이다. 요청이 오면 소유자가 판단한다.
- D1 백업 파일(5-1)에는 지우기 전 자료가 남아 있다. 삭제 요청을 처리한 뒤에는 그 계정이 들어 있는 오래된 백업을 계속 둘지 소유자가 정한다.

### 9-2. 운영진에게 삭제·사본 요청이 왔을 때 (본인이 로그인할 수 없는 경우 등)

본인이 로그인할 수 있으면 마이페이지에서 직접 지우도록 안내한다. 그럴 수 없을 때만 아래 순서로 한다. **요청자가 그 Discord 계정의 주인인지 함대 Discord 에서 먼저 확인한다**(그 계정으로 직접 보낸 메시지).

```bash
# (0) 백업(5-1). <ID> 는 요청자의 Discord ID(숫자). 먼저 무엇이 있는지 센다.
npx wrangler d1 execute <DB_NAME> --remote --command "SELECT 'shared_builds' AS t, count(*) AS n FROM shared_builds WHERE user_sub='<ID>' UNION ALL SELECT 'member_ships', count(*) FROM member_ships WHERE user_sub='<ID>' UNION ALL SELECT 'event_rsvps', count(*) FROM event_rsvps WHERE user_sub='<ID>'"

# (1) 삭제 — 이 순서대로(코드 functions/_shared/member-data.js 와 같은 순서). 없는 표는 건너뛴다.
#     event_ship_assignments → member_ships → shared_builds → member_loadouts → build_comments → build_votes
#     → event_rsvps → event_rsvps_orphan_backup → user_preferences → member_role_lapses → security_sessions
npx wrangler d1 execute <DB_NAME> --remote --command "DELETE FROM event_ship_assignments WHERE user_sub='<ID>'"
# ... 위 순서의 표마다 같은 문장을 한 번씩 실행한다.
```

- 사본 요청: 자료를 내려받는 기능은 없다. 위 표마다 `SELECT * FROM <표> WHERE user_sub='<ID>'` 결과를 모아 요청자에게만 전달한다. `security_sessions.token` 열은 넘기지 않는다.
- 끝나면 (0)의 세기 문장을 다시 돌려 0 인지 확인하고, 요청자에게 처리했다고 알린다.

---

## 부록 A. 운영 환경변수 (Cloudflare Pages)

바인딩·시크릿 전체 목록과 Discord OAuth 설정은 `ADMIN_CMS_RUNBOOK.md`의 "배포 환경변수" 절 참조.
핵심: `DB`(D1), `GALLERY_BUCKET`(R2), `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`,
`DISCORD_CLIENT_ID/SECRET/REDIRECT_URI/GUILD_ID/ROLE_MAP/SESSION_SECRET`, `R2_PUBLIC_BASE_URL`.
