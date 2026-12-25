# Cloudflare 운영 설정 기록

2026-10-04 운영 대시보드에서 확인·수정한 설정이다. 비밀값과 운영 데이터 백업은 이 저장소에 포함하지 않는다.

## 적용된 설정

- SSL 모드를 Full (strict), 최소 TLS를 1.2로 설정했다. TLS 1.3과 HTTPS 강제 연결은 유지한다.
- 사용자 확인에 따라 Under Attack만 해제했다. 일반 DDoS 방어, Bot Fight Mode, Browser Integrity Check는 유지한다.
- 브라우저 캐시 TTL은 기존 응답 헤더를 존중하도록 바꿨다. HTML의 재검증과 버전이 붙은 자산의 장기 캐시 정책은 `_headers`에서 정한다.
- 잘못된 자기 자신으로의 리디렉션을 `https://volt.ceo/*` → `https://www.volt.ceo/${1}`으로 수정하고 활성화했다. 308 응답으로 요청 메서드와 본문을 유지하며 쿼리 문자열도 보존한다.
- 구형 `volt-discord-auth` Worker의 `www.volt.ceo/auth/*` 및 콜백 경로 연결을 해제했다. `/auth/*`는 GitHub와 함께 배포되는 Pages Functions가 처리한다. 구형 Worker는 당시 복구용으로 보존했으며, 아래 2026-10-18 정리에서 삭제했다.
- `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `DISCORD_OPERATION_WEBHOOK_URL`을 Text에서 Secret으로 전환했다. 관리자가 새 관리자 세션 비밀값을 직접 저장했다. 기존 관리자 세션은 다시 로그인해야 한다.
- Pages Functions는 Fail closed로 설정했다. 무료 호출 한도가 소진되면 API 요청에 정적 페이지를 대신 반환하지 않는다.
- 갤러리 R2에 `images.volt.ceo`를 연결하고 최소 TLS 1.2를 설정했다. 새 업로드 기본 주소는 `R2_PUBLIC_BASE_URL=https://images.volt.ceo`다. 이전 공개 주소는 과거 콘텐츠·이력의 링크 보존을 위해 유지한다.
- `https://images.volt.ceo/gallery/*`에만 캐시 적합성을 설정했다. 원본 Cache-Control이 있으면 따르고, 없으면 상태별 기본 TTL을 사용한다. 실제 이미지 GET에서 MISS 다음 HIT를 확인했다. CMS·인증 API는 이 규칙에 포함되지 않는다.

환경변수와 바인딩 변경은 다음 Pages 배포부터 적용된다. 이 기록은 코드 배포와 운영 설정이 서로 다른 작업임을 구분한다.

## 이미지 주소 이전

`R2_PUBLIC_LEGACY_BASE_URLS`는 이전 업로드 기본 주소들의 JSON 배열이다. 같은 `GALLERY_BUCKET`에 연결된 주소만 등록한다. 외부 주소를 임의로 등록하면 안 된다. 현재 주소 및 최대 8개의 HTTPS 이전 주소 아래에서 CMS가 생성한 파일명만 업로드 소유권 확인 대상으로 인정한다. 잘못된 JSON, 인증정보·쿼리가 있는 주소는 무시한다.

이 허용 목록은 이전 사진의 썸네일 생성·소스 조회·교체 정리 기능이 새 도메인 이전 후에도 작동하게 한다. 정리 시 현재 콘텐츠와 전체 변경 이력에서 해당 파일 참조를 다시 확인하므로, 과거 버전 복구에 필요한 원본은 보존한다.

기존 이미지 8개가 새 도메인에서 200 응답하는 것을 확인한 뒤 갤러리 2건과 파트너 3건의 이미지 주소를 이전했다. 제목·본문·게시 상태와 R2 원본은 그대로 보존했으며 이전 주소는 변경 이력에 남는다.
주소 이전으로 변경 이력이 160건에서 165건으로 증가했으며 트리거 21개가 유지되는 것을 확인했다.

## 운영 DB 적용

- 사용자 테이블 10개, 기존 콘텐츠 160건을 로컬 비공개 백업으로 보존하고 SQLite 복원과 마이그레이션을 검증했다. Cloudflare 내부 메타데이터는 백업에 포함하지 않았다.
- 0009, 0011, 0012, 0013, 0015를 적용했다. 기존 0010의 열은 이미 존재하므로 ALTER를 반복하지 않고 대장만 보정했다.
- `cms_history` 시작 스냅샷 160건, 기록 트리거 21개, `idx_rsvp_user` 인덱스를 확인했다. 시작 스냅샷 이전의 변경은 소급 복원할 수 없다.
- 초기 마이그레이션 대장의 과거 항목 날짜는 이번 대장 보정 시각이다. 실제 과거 실행 시각을 의미하지 않는다.
- 고아 참가 기록이 없어 0014 삭제는 실행하지 않았다. `event_rsvps_orphan_backup`만 준비했다. 적용 대장에는 0014가 없다.

## 별도 운영 판단이 필요한 항목

- DNSSEC는 도메인 등록기관에 DS 레코드를 설정해야 완료된다. 등록기관을 확인하지 않은 상태에서 켜지 않았다.
- 메일 사용 여부가 확인되지 않아 MX·SPF·DMARC를 임의로 추가하지 않았다.
- 미리보기는 2026-10-05 별도 DB·R2·테스트 인증정보를 구성하고 CMS 저장까지 검증했다. 운영 개인정보와 비밀값은 복제하지 않았다. 구성은 [CMS 계정·미리 보기 문서](CMS_ACCESS_AND_PREVIEW.md)를 따른다.
- 사용처가 확인되지 않은 기존 Worker, R2 원본 및 변경 이력을 삭제하지 않았다. Workers AI와 유료 기능도 활성화하지 않았다.

## 테스트 완료 후 운영 배포

Pages 빌드 명령은 `node scripts/check-release-gate.mjs`다. `CF_PAGES_COMMIT_SHA`와 정확히 같은 main push의 `Smoke Tests` 전체 성공을 확인한 뒤에만 빌드가 성공한다. 새 실행이 대기·실패 상태이면 과거 성공 결과를 재사용하지 않는다. 실패·취소·알 수 없는 응답·20분 시간 초과는 배포를 차단한다. 기본 조회 간격은 2분이며, GitHub가 요청 한도와 재시도 시각을 알려 주면 그때까지 기다린다. 공개 저장소 조회에는 인증정보가 필요하지 않다. 공유 호출 한도가 자주 소진되면 운영자는 해당 저장소의 Actions 읽기 권한만 가진 토큰을 Pages Production 빌드 비밀값 `VOLT_GITHUB_ACTIONS_READ_TOKEN`으로 설정할 수 있다.

이 명령은 Pages Git 빌드에 적용되며 직접 업로드나 별도의 배포 경로에 대한 접근 통제를 대체하지 않는다. 운영 브랜치를 바꾸면 스크립트도 함께 수정해야 한다. main 이외의 미리보기에는 이 운영 게이트를 적용하지 않는다. 과거 버전으로 재배포할 때 이 스크립트가 없는 커밋은 해당 빌드 명령을 사용할 수 없으므로, 검증된 현재 코드에서 수정·배포하는 방식을 권장한다.

`Deploy Verify`는 Smoke Tests가 통과하면 운영 주소의 HTML 버전을 해당 커밋과 대조한다. Cloudflare가 봇 확인 응답(403과 `cf-mitigated: challenge`)을 보낸 경우에만 고정 운영 주소 `volt-ceo.pages.dev/.well-known/volt-release`의 308 응답과 `X-VOLT-Production-Commit`을 대조한다. Pages가 해당 main 커밋의 검사를 통과한 빌드에만 이 값을 넣는다. 이 경로에서는 운영 주소의 HTML을 직접 확인하지 못했다는 경고를 남긴다. 일반 403, 서버 오류, 버전 불일치는 배포 기록으로 대신하지 않는다. 운영자 PC에서는 `node scripts/check-deploy-sync.mjs`로 운영 주소를 직접 확인할 수 있다.

## 기존 갤러리 썸네일

CMS 이미지 변환은 `blob:` 이미지 URL 대신 `createImageBitmap`으로 파일을 직접 디코딩한다. 기존 CSP를 유지하며 최대 640px WebP 썸네일을 만든다. 원본은 보존하고, 더 작은 결과만 저장하며 동시 수정 충돌 때 생성한 파일은 정리한다. 디코딩 오류는 크기 유지로 집계하지 않는다. 신규 업로드의 변환 실패는 원본 업로드를 유지한다.

## 검증

- 문법·링크·마이그레이션 규약·HTML 사용 검사 및 린트 통과. 서버 테스트 211개와 Playwright 317개 통과. 배포 게이트 4개와 운영 CSP 아래 썸네일 저장·충돌·디코딩 실패 검사를 포함한다.
- 운영 홈·관리자 화면·공개 콘텐츠 API의 정상 응답, 비로그인 관리자 API의 401 거부, 인증 API의 no-store를 확인했다.
- Discord 로그인 시작과 실제 콜백 후 로그인을 확인했다. 마이페이지에 사용자 프로필·Discord 역할·정식 멤버 상태가 표시된다. 참가 일정 등의 운영 데이터를 테스트용으로 추가하지는 않았다.
- 대표 주소의 308 이동이 경로·쿼리를 보존하며, 기존 이미지 8개는 새 도메인에서 정상 응답한다.
- DB 백업 SQLite의 무결성 검사는 `ok`다. 운영 이미지 주소 변경 5건이 이력에 기록돼 전체 165건이다.

## 참고

- [Worker 경로](https://developers.cloudflare.com/workers/configuration/routing/routes/)
- [R2 공개 도메인](https://developers.cloudflare.com/r2/buckets/public-buckets/)
- [Pages 실패 시 동작](https://developers.cloudflare.com/pages/functions/routing/#fail-open--closed)
- [Pages 빌드 명령과 환경변수](https://developers.cloudflare.com/pages/configuration/build-configuration/)
- [GitHub workflow 실행 조회](https://docs.github.com/en/rest/actions/workflow-runs)


## 구형 Worker 영구 삭제 — 2026-10-18

- 현행 홈페이지와 최신 Comms 소스에서 의존성이 없고, 이전 이후의 운영 호출이 없음을 확인한 `volt-discord-auth`, `volt-comms-api`를 사용자 실행 직전 확인 후 영구 삭제했다.
- 삭제 후 계정의 Workers 및 Pages 목록에는 홈페이지와 별도 아트 Pages 프로젝트만 남았다. 두 구형 주소는 404이며 홈페이지 200, 현행 Discord 로그인 302, 공지 API 200을 확인했다.
- `/auth/*`는 계속 Pages Functions가 처리한다. Pages 프로젝트, D1/R2, 현행 Discord 애플리케이션과 인증정보는 삭제하지 않았다. 실제 Comms 음성 서버의 종단 간 연결 검증을 뜻하지 않는다.
- 삭제 전 버전·구성·변수 이름 및 사용 여부 기록은 저장소 밖에 보관했다. 브라우저 편집기 제약으로 전체 소스를 내보내지 못했으며, 영구 삭제한 Worker는 제품 내에서 복구할 수 없다.


## volt-fleet.com 으로 이전 — 2026-12-25 (20261225-04)

volt.ceo 가 2026-12-23 에 만료돼 12월 25일부터 www.volt.ceo 와 images.volt.ceo 가 열리지 않는다. 대표 주소는 `www.volt-fleet.com` 이다. 코드에서 주소를 적는 곳은 `functions/_shared/site-address.js` 하나다.

사이트 밖에서 할 일(순서대로):

1. Pages 프로젝트 `volt-website` 가 있는 Cloudflare 계정에서 volt-fleet.com 을 산다(Domain Registration). 같은 계정에서 사면 네임서버를 따로 바꾸지 않는다. 자동 갱신을 켜 둔다.
2. Pages 프로젝트 `volt-website` 의 Custom domains 에 `www.volt-fleet.com` 과 `volt-fleet.com` 을 더하고 둘 다 Active 가 되는지 본다. DNS 기록만 있고 여기에 없으면 522 가 나온다.
3. Discord 개발자 화면의 OAuth2 → Redirects 에 `https://www.volt-fleet.com/auth/discord/callback` 을 더한다. 이것이 없으면 로그인만 되지 않는다.
4. 새 영역의 설정을 위 '적용된 설정'과 같게 맞춘다: HTTPS 강제 연결, SSL Full (strict), 최소 TLS 1.2, 브라우저 캐시 TTL 은 기존 응답 헤더를 따름, Bot Fight Mode 와 Browser Integrity Check 켬.

바꾸지 않아도 되는 것:

- `DISCORD_REDIRECT_URI`: 떠난 주소를 가리키고 있으면 코드가 대표 주소로 바꿔 보낸다(`discordRedirectUri`). 새 주소로 고쳐 두어도 된다.
- `R2_PUBLIC_BASE_URL` 과 사진용 도메인: 올린 사진은 사이트가 `GALLERY_BUCKET` 에서 직접 내보낸다(`/gallery/…`, `functions/gallery/[file].js`). images.volt.it.kr 을 따로 연결하지 않는다.
- 운영 DB 의 사진 주소: images.volt.ceo 로 저장된 주소는 읽을 때 새 주소로 바뀐다(`currentPictureUrl`). 항목을 다시 저장하면 새 주소로 적힌다. 변경 이력에는 옛 주소가 그대로 남는다.

옛 주소:

- www 없는 주소, volt.it.kr, www.volt.it.kr, volt.ceo, www.volt.ceo, volt-ceo.pages.dev 는 대표 주소의 같은 화면으로 넘긴다(308, 브라우저가 한 시간 기억). volt.ceo 를 갱신하면 Pages 의 Custom domains 에 남겨 둔 그 주소에서 넘어온다.
- volt.it.kr 은 2026-12-22 에 가비아에 등록했지만 네임서버가 elisa · rob 으로 잘못 적혀 연결되지 않았다. 바르게 하려면 cameron · monika(ns.cloudflare.com)로 바꾼다. 연결되면 대표 주소로 넘어온다.
- 로그인 쿠키와 브라우저에 저장한 값은 주소마다 따로라 옮겨 오지 않는다. 계정에 저장한 것은 다시 로그인하면 나온다.
- `data/external/uex/ship-market.json` 의 옛 주소는 수집할 때의 기록이라 다음 수집 때 바뀐다. 저장소 밖의 봇(VOLT Network Command)과 Cloudflare 분석이 옛 주소를 쓰는지는 따로 확인한다.
