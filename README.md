# VOLT Fleet Website

한국 커뮤니티 Star Citizen 물류·무역 전문 함대 **VOLT**의 공식 홈페이지입니다.

> Voyagers of Logistics & Trade  
> 물류와 무역을 위해 여행하는 항해자

- 라이브 사이트: https://www.volt.ceo
- Discord: https://discord.gg/voltstarcitizen
- RSI 공식 페이지: https://robertsspaceindustries.com/orgs/VOLT

이 저장소는 **Cloudflare Pages에 배포되는 풀스택 애플리케이션**입니다. 프런트엔드는 빌드 과정 없는 정적 HTML/CSS/Vanilla JS이고, 백엔드는 같은 저장소의 `functions/` 디렉토리에 있는 **Cloudflare Pages Functions**로 동작합니다. `main` 브랜치에 반영하면 프런트엔드와 Functions가 함께 자동 배포됩니다. 프런트엔드 번들 빌드는 없고, Pages 빌드 명령 `node scripts/check-release-gate.mjs` 가 같은 커밋의 Smoke Tests 성공을 기다리는 배포 게이트 역할만 합니다([운영 설정](docs/CLOUDFLARE_CONFIGURATION.md)).

백엔드는 다음 Cloudflare 리소스에 의존합니다.

- **D1**(`DB`) — 공지·일정·갤러리·협력함대·임원진·연혁·함선 보정값 등 CMS 콘텐츠 저장
- **KV**(`RATE_LIMIT_KV`) — AI 사용량 집계와 기존 집계 이전. 인증 요청의 제한은 D1에서 원자적으로 처리
- **R2**(`GALLERY_BUCKET`) — 관리자 이미지 업로드 저장소
- **Discord OAuth** — 소셜 로그인(`/auth/discord/*`)과 회원 기능의 역할 확인. CMS 관리자는 비밀번호 인증 또는 `ADMIN_DISCORD_ROLES` 에 든 Discord 역할 로그인(이 역할 전원이 CMS 관리자 권한을 받음)

바인딩과 환경변수는 Cloudflare Pages 대시보드에서 설정합니다. `ADMIN_SESSION_SECRET`, `ADMIN_PASSWORD`, Discord 인증 비밀값과 `DISCORD_OPERATION_WEBHOOK_URL`은 Secret으로 저장하고, `UEX_API_BASE_URL` 등 공개 주소는 Text로 저장합니다. `functions/` 디렉토리 규칙으로 배포되므로 `wrangler.toml`은 필요하지 않습니다. [2026-10-04 운영 설정 적용 기록](docs/CLOUDFLARE_CONFIGURATION.md)을 참고하세요.

---

## 문서 색인

| 문서 | 내용 |
|---|---|
| [`docs/OPERATIONS_RUNBOOK.md`](docs/OPERATIONS_RUNBOOK.md) | 배포 파이프라인 · D1 마이그레이션 대장/적용/롤백 · 운영 체크리스트 |
| [`docs/ADMIN_CMS_RUNBOOK.md`](docs/ADMIN_CMS_RUNBOOK.md) | 관리자 CMS 사용법 · 환경변수 · Discord OAuth · 콘텐츠 입력 기준 |
| [`docs/ship-data-pipeline.md`](docs/ship-data-pipeline.md) | 함선 데이터 소스(RSI Ship Matrix)·가격·EN 생성 파이프라인 |
| [`docs/shipdb-live-data-layer.md`](docs/shipdb-live-data-layer.md) | (기록용 — Erkul 미사용 결정 2026-11-18) ShipDB 2.0 라이브 데이터 레이어(Erkul stats/market) 구조·Safe Apply |
| [`docs/shipdb-description-translation.md`](docs/shipdb-description-translation.md) | 함선 설명 KO 번역 정책·stale 처리 |
| [`docs/shipdb-new-ship-candidates.md`](docs/shipdb-new-ship-candidates.md) | 신규 함선 후보 분류표(보류/제외/수동매핑) |
| [`docs/shipdb-erkul-rewrite-audit.md`](docs/shipdb-erkul-rewrite-audit.md) | (기록용) ShipDB Erkul 재작성 v2 — 현행 필드 전수 감사(승인 기록) + PM 9개 결정 |
| [`docs/shipdb-erkul-rewrite-plan.md`](docs/shipdb-erkul-rewrite-plan.md) | (기록용) ShipDB Erkul 재작성 v2 — 0~3단계 실행 계획(미착수, 승인 대기) |
| [`docs/shipdb-rewrite-consumer-map.md`](docs/shipdb-rewrite-consumer-map.md) | 재작성 0.1 — 제거/격리 대상 필드의 소비처 전수 맵 + 재주입 위험 |
| [`docs/shipdb-rewrite-id-mapping.md`](docs/shipdb-rewrite-id-mapping.md) | 재작성 0단계 — 제외 37척 ID 매핑(중복 에디션 별칭·컨셉 카탈로그) |
| [`docs/shipdb-rsi-official-audit.md`](docs/shipdb-rsi-official-audit.md) | RSI 공식 카탈로그 30척 출처 감사표(concept 28/flight-ready 2, 빈값 보고) |
| [`docs/shipdb-rewrite-3-1-comparison.md`](docs/shipdb-rewrite-3-1-comparison.md) | 재작성 3.1 전후(OFF/ON) 응답 비교 — 허용 차이만, 그 외 실패 |
| [`docs/SECURITY_CSP.md`](docs/SECURITY_CSP.md) | CSP 최종 태세·전수 검색 결과·예외·검증법 |
| [`docs/LOCALIZATION_USAGE.md`](docs/LOCALIZATION_USAGE.md) | i18n(KO/EN) 사용 규칙 |
| [`docs/QA.md`](docs/QA.md) · [`docs/playwright-qa-scenarios.md`](docs/playwright-qa-scenarios.md) | QA 시나리오 |
| [`docs/RELEASE_NOTES.md`](docs/RELEASE_NOTES.md) | 마일스톤 릴리스 요약 |
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | 마감 후 이관한 잔여 품질 부채 |
| [`docs/MILESTONE_C.md`](docs/MILESTONE_C.md) | 마일스톤 C(운영 정착·정합성) — 완료 |
| [`docs/MILESTONE_D.md`](docs/MILESTONE_D.md) | 마일스톤 D(회복탄력성·권한 정합) — 완료 |
| [`docs/MILESTONE_G.md`](docs/MILESTONE_G.md) | 마일스톤 G(SEO·공유 품질) — 완료 |
| [`docs/MILESTONE_H.md`](docs/MILESTONE_H.md) | 마일스톤 H(모바일 환경·코드 최적화) — 완료 |
| [`docs/WORK_STATUS.md`](docs/WORK_STATUS.md) | 세션 간 작업 상태·소유 기준·운영자 대기 항목 |

---

## 현재 상태

| 항목 | 내용 |
|---|---|
| 사이트 유형 | SPA 스타일 공식 홈페이지 + Pages Functions 백엔드 |
| 프런트엔드 | HTML / CSS / Vanilla JavaScript (빌드 없음) |
| 백엔드 | Cloudflare Pages Functions (`functions/`) |
| 데이터 저장소 | D1(콘텐츠) · KV(rate limit) · R2(이미지) |
| 콘텐츠 데이터 | 관리자 CMS(`/api/*`, D1) 우선, `data/volt-data.js`의 `window.VOLT_DATA`는 폴백/시드 |
| 인증 | Discord OAuth 소셜 로그인 + 관리자 RBAC |
| 배포 | Cloudflare Pages (프런트 + Functions 동시) |
| 기본 브랜치 | `main` |
| 에셋 버전 | `sw.js`의 `CACHE_VERSION`이 단일 진실원본 (매 배포마다 갱신) |
| 분석 | Cloudflare Web Analytics 자동 설치 사용 |
| 보안 헤더 | `_headers`에서 관리 |

---

## 핵심 기능

| 기능 | 설명 |
|---|---|
| 섹션형 홈페이지 | 메뉴 선택 시 같은 페이지 안에서 섹션 전환 |
| URL 해시 라우팅 | `#about`, `#ships`, `#policy-section-1` 같은 직접 링크 지원 |
| 다크 전용 테마 | 브랜드 톤 고정 (F-2에서 라이트 테마 제거) |
| 반응형 내비게이션 | 데스크톱 메뉴와 모바일 햄버거 메뉴 지원 |
| 전역 검색 | 공지, 함선, FAQ, 연혁, 정책 등 사이트 전체 검색 |
| 공지사항 | 태그 필터, 최신순 정렬, 더 보기 지원 |
| 함선 데이터베이스 | 검색, 역할 태그 필터, 제조사 필터, 미구현 제외, 정렬, 상세 모달 지원 |
| 일정 | 작전 및 이벤트 리스트 표시 |
| 운영정책 | 정책 전문 표시, 조항별 링크 복사 지원 |
| FAQ | 아코디언 방식의 질문/답변 UI |
| 무역가이드 | Star Citizen 물류·무역 입문 안내 |
| 스트리머 | 공식 스트리머 카드와 푸터 링크 자동 동기화 |
| 갤러리 | 이미지 등록 시 그리드와 라이트박스 자동 표시 |
| OG/Twitter 메타 | 링크 공유용 대표 이미지와 설명 제공 |
| PWA Manifest | 홈 화면 설치용 manifest와 아이콘 정보 제공 |
| 보안 헤더 | CSP enforce, HSTS, X-Frame-Options 등 적용 |
| 무역플래너 | 함선·화물·인원·위험도 기반 작전 적합도/수익 계산, UEX 시세 연동, Discord 브리핑 |
| Discord 로그인 | Discord OAuth 소셜 로그인(`/auth/discord/*`) |
| 마이페이지 | 참가 일정, 격납고(즐겨찾기 함선), 무역플래너 저장값 |
| 일정 참가(RSVP) | 참가/대기/불참 선택 및 상태별 집계 |
| 관리자 CMS | `/admin`에서 공지·일정·갤러리·협력함대·임원진·연혁·함선 보정 CRUD + 이미지 업로드 |

---

## 사이트 메뉴 구성

| 메뉴 | 목적 |
|---|---|
| 소개 | VOLT 소개, 핵심 가치, 함대 정보 |
| 연혁 | 함대 주요 이정표 |
| 임원진 | 운영진 및 역할 소개 |
| 공지 | 함대 소식과 정책/작전 안내 |
| 함선DB | Star Citizen 주요 함선 탐색 도구 |
| 일정 | 작전 및 이벤트 예정 |
| 무역허브 | 함대 전용 교역 시스템 안내 |
| 스트리머 | 공식 스트리머 소개 |
| 갤러리 | 활동 이미지 모음 |
| 정책 | 함대 운영정책 전문 |
| FAQ | 자주 묻는 질문 |
| 무역가이드 | 신규/입문자를 위한 무역 안내 |
| 가입하기 | 지원 절차, 지원서, Discord 링크 |

위 표는 기본 안내 섹션입니다. 이 밖에 마이페이지·협력함대·통신 규정(comms)과 도구 섹션(로드아웃, 무역플래너, 무역 경로·시장·투어, 임무·운송·채광·제작·개인 장비, 성계 지도, VOLT AI)이 있으며, 전체 목록은 `js/navigation.js` 의 `VALID_SECTIONS`(28개)입니다.

---

## 폴더 구조

```text
volt-website/
├── index.html                  메인 페이지와 섹션 구조
├── 404.html                    잘못된 주소 접근 시 표시되는 페이지
├── guide/index.html            SEO용 독립 무역 가이드 정적 페이지(별도 static-guide-* 스타일)
├── README.md                   프로젝트 운영 문서
├── _headers                    Cloudflare Pages 보안/캐시 헤더
├── manifest.json               PWA manifest
├── robots.txt                  검색 엔진 크롤링 안내
├── sitemap.xml                 검색 엔진용 사이트맵
├── sw.js                       서비스 워커 / 캐시 제어
├── css/                        13개: styles.css(공통 디자인·반응형) + 화면별 CSS(loadout·gear·routes·market·tours·missions·mining-extra·fabricator·starmap, 처음 열 때 받음)·motion 등
├── js/                         46개 — 아래는 주요 파일만 표시(도구 화면별 파일: loadout*·gear*·starmap*·routes·market·tours·missions·hauling·mining·fabricator·journey* 등)
│   ├── theme-init.js           다크 테마 고정(렌더 전 실행)
│   ├── main.js                 오케스트레이터: 섹션 렌더, 모달, CMS fetch, 모듈 init(deps) 주입
│   ├── i18n.js                 KO/EN 번역 테이블·언어 전환
│   ├── navigation.js           내비게이션/해시 라우팅
│   ├── search-modal.js         전역 검색 오버레이
│   ├── notices.js              공지 렌더러 (VOLT_NOTICES)
│   ├── schedule.js             일정/RSVP 렌더러 (VOLT_SCHEDULE)
│   ├── leadership.js           임원진 카드·상세 모달 (VOLT_LEADERSHIP)
│   ├── site-content.js         연혁·FAQ·정책·무역가이드·가입단계·무역허브 피처 렌더러
│   ├── ships.js                함선DB UI 계층 (VOLT_SHIPS) — 함선DB를 처음 쓸 때 받음
│   ├── landing.js              랜딩 히어로·스타맵·운영 패널 (VOLT_LANDING)
│   ├── trade-planner.js        무역플래너 (VOLT_TRADE_PLANNER) — 플래너를 처음 열 때 받음
│   ├── uex.js / uex-panel.js   UEX 시세 연동·거래 후보 패널 — 플래너를 처음 열 때 받음
│   ├── mypage.js               마이페이지 (VOLT_MYPAGE)
│   ├── auth-ui.js              로그인/로그아웃 헤더 UI (VOLT_AUTH_UI)
│   └── volt-ai.js              VOLT AI 페이지 기능
├── data/
│   ├── volt-data.js            CMS 폴백/시드 + 정적 콘텐츠(함대 정보, 함선 기본값, FAQ, 정책, 스트리머 등)
│   ├── volt-localization.js    무역품 한글 검색용 번역 데이터
│   └── *.json                  RSI 함선 매트릭스, 시세 데이터
├── functions/                  Cloudflare Pages Functions(백엔드)
│   ├── api/                    공개 API(notices, events, gallery, uex, rsvp 등) + admin/ CRUD
│   ├── auth/                   Discord OAuth 로그인/콜백/로그아웃
│   └── _shared/                인증, RBAC, CMS, 스키마, HTTP 유틸
├── admin/                      관리자 CMS 페이지(index.html, admin.js, admin.css)
├── migrations/                 D1 스키마/시드 마이그레이션(SQL)
├── scripts/                    캐시 버전 갱신, 데이터 빌드, 점검 스크립트
├── tests/                      smoke(Playwright) + functions(Node 테스트)
└── assets/
    └── images/
        ├── VOLT_logo.webp      기본 로고(웹 최적화)
        ├── og-image.png        공유 미리보기 이미지
        ├── icons/              PWA 아이콘
        ├── streamers/          스트리머 이미지
        └── gallery/            갤러리 이미지(R2 업로드 사용 시 외부 URL)
```

---

## 운영 원칙

콘텐츠는 **저장 위치가 두 갈래**로 나뉩니다. 무엇을 어디서 고칠지 먼저 구분해야 합니다.

> **운영 콘텐츠(공지·일정·갤러리·협력함대·임원진·연혁·함선 보정)는 `/admin` 관리자 CMS에서 처리합니다.**

이 항목들은 D1에 저장되고 `/api/*`로 제공되며, 프런트엔드는 `fetchCmsCollection()`으로 불러옵니다. API 요청이 실패한 경우에만 `data/volt-data.js`의 정적 값을 임시로 표시합니다. API가 정상 응답한 빈 목록은 그대로 빈 목록으로 표시합니다. 따라서 정적 배열을 수정해도 운영 중인 CMS 목록에는 반영되지 않습니다.

> **CMS 엔드포인트가 없는 정적 콘텐츠(함대 기본 정보, FAQ, 정책, 스트리머, 무역허브, 무역가이드)는 `data/volt-data.js`에서 직접 수정합니다.** 함선 사실 데이터는 아래 ShipDB 절차를 따릅니다.

새 화면 구조가 필요할 때만 `index.html`, `js/main.js`, `css/styles.css`를 함께 수정합니다. 아래 "자주 하는 수정"의 `volt-data.js` 예시는 정적 콘텐츠 또는 시드값 기준이며, 운영 중 공지·일정·갤러리는 관리자 CMS에서 다루는 것을 권장합니다.

---

## 자주 하는 수정

### 1. 공지 추가

운영 공지는 `/admin/`의 공지 탭에서 추가합니다. 아래는 정적 폴백 데이터를 관리할 때의 예시입니다.

```javascript
{
    id: "ann-007",
    date: "2026.06.01",
    title: "공지 제목",
    content: "공지 내용",
    tag: "공지",
    tagColor: "orange"
}
```

권장 태그는 다음과 같습니다.

```text
공지 / 정책 / 작전 / 시스템
```

공지는 날짜 기준 최신순으로 정렬됩니다.

---

### 2. 작전 일정 추가

운영 일정은 `/admin/`의 일정 탭에서 추가합니다. 아래는 정적 폴백 데이터를 관리할 때의 예시입니다.

```javascript
{
    id: "cal-005",
    date: "2026.09",
    dateLabel: "2026년 9월 예정",
    title: "작전명",
    description: "작전 설명",
    type: "작전",
    status: "예정"
}
```

권장 상태값은 다음과 같습니다.

```text
예정 / 대기 / 계획
```

---

### 3. 함선 추가

함선 사양·분류·태그는 `data/volt-data.js`의 `ships` 배열에서 추가하지 않습니다.
공개 함선 데이터는 게임 파일 기반 canonical 파이프라인(`npm run shipdb:canonical:build`)에서 생성합니다(Erkul 동기화는 2026-11-18 폐기). 신규 함선 반영과 데이터 재생성은
[`docs/OPERATIONS_RUNBOOK.md`](docs/OPERATIONS_RUNBOOK.md)의 ShipDB 절차를 따릅니다.
관리자 CMS의 함선DB 탭에서는 기존 함선의 표시 이름과 숨김 여부만 수정합니다.

---

### 4. FAQ 추가

`faq` 배열에 새 항목을 추가합니다.

```javascript
{
    q: "질문 내용",
    a: "답변 내용"
}
```

FAQ는 전체 검색에도 자동 포함됩니다.

---

### 5. 스트리머 추가

`streamers` 배열에 새 항목을 추가합니다.

```javascript
{
    id: "streamer-id",
    name: "이름",
    platform: "치지직",
    description: "짧은 소개",
    image: "assets/images/streamers/example.webp",
    imagePosition: "center center",
    channelUrl: "https://...",
    sections: [
        { title: "📢 소개", content: "내용" }
    ]
}
```

- 이미지는 `assets/images/streamers/`에 넣습니다. 확장자는 실제 형식과 같아야 합니다(`npm run check`가 검사). 형식이 다른 파일은 `npm run images:optimize`가 WebP로 바꿔 줍니다.
- `imagePosition`은 얼굴이나 주요 피사체 위치가 잘 보이도록 조정할 때 사용합니다.
- 푸터 스트리머 링크는 자동 갱신됩니다.

---

### 6. 갤러리 이미지 추가

1. 이미지를 `assets/images/gallery/`에 업로드합니다.
2. `gallery` 배열에 항목을 추가합니다.

```javascript
{
    id: "gallery-001",
    src: "assets/images/gallery/lazarus-raid.jpg",
    thumb: "assets/images/gallery/lazarus-raid-thumb.jpg",
    title: "Lazarus Complex 레이드",
    date: "2025.08.02",
    description: "하반기 첫 공식 단체 작전"
}
```

- `src`는 원본 이미지입니다.
- `thumb`는 썸네일 이미지입니다.
- `thumb`가 없으면 `src`를 그대로 사용해도 됩니다.
- 권장 포맷은 `webp`입니다.

---

### 7. 운영정책 수정

`policy.sections`에서 조항을 수정합니다.

```javascript
{
    title: "3조 · 닉네임 규정",
    notice: "디스코드 이름은 인게임 핸들 닉네임과 통일해야 합니다. 예시: 롱만(VOLT_Longman)",
    items: [
        { num: "금지", text: "운영진을 사칭하거나 오해를 유발하는 닉네임" }
    ]
}
```

정책 조항은 사이트에서 링크 복사 기능과 연결됩니다.

---

## 새 기능을 추가할 때

새 섹션이나 기능을 추가할 때는 보통 아래 파일을 함께 수정합니다.

| 파일 | 수정 내용 |
|---|---|
| `data/volt-data.js` | 기능에 필요한 데이터 구조 추가 |
| `index.html` | 섹션, 버튼, 입력창, 메뉴 추가 |
| `js/main.js` | 렌더링 함수, 이벤트 핸들러, 상태값 추가 |
| `css/styles.css` | UI 스타일, 반응형, 라이트 모드 보정 추가 |

`main.js`에서 새 섹션을 라우팅하려면 `VALID_SECTIONS`에도 섹션 ID를 추가해야 합니다.

---

## 배포 방법

현재 배포는 다음 흐름입니다.

```text
1. 파일 수정
2. GitHub main 브랜치에 반영
3. Cloudflare Pages 자동 배포
4. https://www.volt.ceo 에서 확인 (node scripts/check-deploy-sync.mjs 로 캐시 버전 동기화 자동 점검)
```

프런트엔드 빌드는 없습니다. Pages 빌드 명령 `node scripts/check-release-gate.mjs` 는 같은 main 커밋의 Smoke Tests 가 성공해야 통과하는 배포 게이트입니다.

---

## 배포 전 체크리스트

배포 전에는 아래 항목을 확인합니다.

```text
□ index.html 문법 오류 없음
□ data/volt-data.js 쉼표, 따옴표, 배열 구조 오류 없음
□ 새 이미지 경로가 실제 파일 위치와 일치함
□ CSS/JS/HTML/data 수정 후 캐시 버전 갱신 (CI 가 검사: scripts/check-cache-version.mjs)
□ npx playwright test 스모크 테스트 전체 통과
□ 다크 모드와 라이트 모드 모두 확인
□ 모바일 480px / 768px 폭 확인
□ 검색, 필터, 모달, FAQ, 메뉴 동작 확인
□ 외부 링크 target="_blank" + rel="noopener noreferrer" 확인
```

---

## 배포 후 확인

배포 후 라이브 사이트에서 아래를 확인합니다.

```text
□ 메인 화면 로고와 히어로 영역 정상 표시
□ 상단 메뉴와 모바일 메뉴 정상 동작
□ 공지 태그 필터와 더 보기 정상 동작
□ 함선 검색 / 역할 필터 / 제조사 필터 / 미구현 제외 / 정렬 정상 동작
□ 함선 상세 모달과 RSI 링크 정상 동작
□ 전역 검색 열기, 검색 결과 이동 정상 동작
□ FAQ 아코디언 정상 동작
□ 정책 링크 복사 정상 동작
□ 라이트 모드에서 select, 카드, 텍스트 대비 정상
□ Discord, 지원서, RSI 링크 정상 연결
```

최신 파일 반영 여부는 라이브 페이지 소스의 `?v=` 캐시 버전이 **저장소 `sw.js`의 `CACHE_VERSION`과 일치**하는지로 확인합니다(특정 버전 숫자를 외우지 않습니다 — 매 배포마다 갱신됨).

`main` 반영 시 GitHub Actions(`.github/workflows/deploy-verify.yml`)가 이 점검을 자동 실행합니다.
`?v=` 가 일치하더라도 운영 Pages 주소의 `X-VOLT-Production-Commit` 이 그 main 커밋과 같아야 성공으로 봅니다(버전을 올리지 않은 커밋이 이전 배포를 보고 성공하지 않도록). 그 밖에
라이브에 접근 가능한 환경(운영자 PC 등)에서 아래 한 줄로 직접 점검합니다.

```powershell
node scripts/check-deploy-sync.mjs
```

`✅ 동기화 일치`면 라이브가 최신 커밋을 서빙 중입니다. `❌ 불일치`면 배포 미반영/캐시 지연, `⚠️ 확인 불가`면 네트워크나 Cloudflare 봇 챌린지로 라이브를 읽지 못한 상태입니다(브라우저로 직접 소스 확인).

---

## 캐시와 버전 관리

정적 에셋은 강한 캐시가 적용될 수 있으므로 CSS, JS, HTML, 데이터 파일(`data/`)을 수정한 경우 캐시 버전을 일괄 갱신합니다. CI(`npm run check:cache-version -- --base <이전 커밋>`)가 main push·PR 에서 누락을 막습니다.

```powershell
node scripts/update-cache-version.js YYYYMMDD-NN
```

이 스크립트는 `index.html`, `admin/index.html`, `guide/index.html`, `sw.js`의 버전과 `sitemap.xml`의 lastmod를 함께 갱신하고,
버전 쿼리가 누락된 에셋 참조나 존재하지 않는 프리캐시 항목이 있으면 실패합니다.

버전 예시는 다음과 같습니다.

```text
20260530-01
```

브라우저에 이전 화면이 보이면 강력 새로고침을 하거나 Cloudflare 캐시 상태를 확인합니다.

---

## 개발 규칙

### JS/CSS 비대화 방지

`js/main.js`(약 2,000줄 — 기능 분리로 축소 중)는 더 이상 키우지 않습니다.

- **신규 기능 JS는 별도 파일**로 추가합니다: `js/<feature>.js` (예: `js/volt-ai.js`)
- `index.html`에서 `js/main.js` 뒤에 `?v=` 버전 쿼리와 함께 로드합니다
- `sw.js`의 `STATIC_ASSETS` 프리캐시 목록에도 추가합니다
- 기존 main.js 코드 수정은 허용하되, 새 기능 블록을 main.js에 직접 추가하지 않습니다
- 규모가 큰 신규 CSS도 같은 원칙으로 분리를 검토합니다

### 스모크 테스트

Playwright 스모크 테스트가 핵심 사용자 흐름을 보호합니다. `main` push/PR 시
GitHub Actions(`.github/workflows/smoke.yml`)에서 자동 실행됩니다.

```bash
npm install                      # 최초 1회
npx playwright install chromium  # 최초 1회 (브라우저)
npm run check                    # 문법 검증 + 링크 검증 + Biome 린트 (CI에서도 자동 실행)
npm run three:vendor             # three.js 를 node_modules 에서 줄여(esbuild) assets/vendor/three-<버전>/ 에 다시 쓴다 (check 가 바이트 비교)
npm run images:optimize          # 개인 장비 사진 재압축·목록용 작은 사본, 스트리머 사진 형식 맞추기 (sharp, check 가 검사)
npm run lint                     # Biome 린트만 단독 실행
npm run check:links              # 로컬 에셋/앵커 링크 검증만 단독 실행
npm run test:functions           # 백엔드 Functions 단위 테스트 (CI에서도 자동 실행)
npx playwright test              # 전체 스모크 + 접근성(axe) 실행
npm run serve                    # 로컬 미리보기 (http://127.0.0.1:8787, 이 PC 에서만 접속)
```

### 품질 자동화

- **린트(Biome)**: `npm run check`에 통합되어 있습니다. 현재 정책은 "회귀 방지망"으로,
  실제 버그성 규칙은 에러로 막고, 기존 코드의 스타일/미사용 변수 등은 경고로 띄워 가시화만
  합니다(`biome.json`). 정리하면서 경고를 줄이고 규칙을 에러로 승격해 나갑니다.
- **포매터**: 현재 저장소는 들여쓰기가 파일별로 섞여 있어(4-space/2-space) 일괄 포맷은
  큰 위험 diff가 됩니다. 들여쓰기 통일은 별도 후속 작업으로 두고, 지금은 포매터를 끈 상태입니다.
- **링크 검증**(`scripts/check-links.mjs`): HTML의 로컬 에셋 경로와 페이지 내 앵커(`#id`)를
  오프라인으로 검사합니다. 외부 URL과 서버 라우트(`/api`, `/auth`)는 동적이라 건너뜁니다.
- **innerHTML 래칫**(`scripts/check-inner-html.mjs`): XSS 위험 싱크(innerHTML 등) 사용 수가
  파일별 베이스라인을 넘으면 실패합니다. 새 렌더링 코드는 textContent/createElement를 우선하고,
  싱크 사용을 줄이면 베이스라인도 함께 내려 래칫을 조입니다.
- **접근성 래칫**(`tests/smoke/a11y.spec.js`): axe-core로 홈·모바일 메뉴·함선 모달의
  critical/serious 위반을 검사합니다. 기존에 알려진 위반은 화면별 allowlist로 통과시키되,
  allowlist에 없는 새 위반이 생기면 실패합니다. allowlist는 갚아야 할 접근성 부채이며
  아래 항목을 점진적으로 해결한 뒤 제거합니다.
  - `color-contrast` — 라이트/다크 테마 대비 보정
  - `aria-dialog-name` — 전역 모달에 접근 가능한 이름(`aria-labelledby`) 부여
  - `nested-interactive` / `aria-allowed-role` — 함선 카드/모달 인터랙티브 중첩 구조 개선
  - `heading-order` — 섹션 제목 단계(h2→h3) 정리(참고용 moderate)

테스트는 `tests/smoke/`에 있으며 백엔드 API는 `tests/smoke/helpers.js`에서 모킹합니다.
기능을 추가하거나 수정하면 해당 흐름의 스모크 시나리오도 함께 추가합니다.

백엔드 Functions(로그인 rate limit, 세션 서명 검증, 업로드 타입 검증, 공지 CRUD,
RSVP 권한)는 `tests/functions/`에서 Node 내장 테스트 러너로 검증합니다. D1/KV/R2는
`tests/functions/helpers.mjs`의 모의 바인딩을 사용하며 별도 의존성이 필요 없습니다.

---

## Cloudflare Web Analytics

현재 사이트는 **Cloudflare Web Analytics 자동 설치(auto install)**를 사용하는 방향입니다.

따라서 `index.html`에 Web Analytics 스크립트를 수동으로 넣지 않습니다. 자동 설치와 수동 스크립트를 동시에 사용하면 방문이 중복 집계될 수 있습니다.

```text
권장 상태:
Cloudflare Web Analytics auto_install ON
index.html 수동 beacon 스크립트 없음
```

---

## 보안 헤더와 CSP

보안/캐시 헤더는 `_headers`에서 관리합니다.

현재 주요 헤더는 다음과 같습니다.

| 헤더 | 목적 |
|---|---|
| `X-Content-Type-Options: nosniff` | MIME sniffing 방지 |
| `X-Frame-Options: DENY` | iframe 삽입 방지 |
| `Referrer-Policy: strict-origin-when-cross-origin` | referrer 노출 최소화 |
| `Permissions-Policy` | 카메라, 마이크, 위치 권한 차단 |
| `Strict-Transport-Security` | HTTPS 강제 |
| `Cross-Origin-Opener-Policy: same-origin` | 브라우징 컨텍스트 격리 강화 |
| `Content-Security-Policy` | CSP 위반 차단 |

현재 enforce CSP의 `script-src`와 `style-src`에는 `unsafe-inline`이 없습니다(아래 Stage A·B 완료, `docs/SECURITY_CSP.md`).

**인벤토리 결과**: HTML에는 실행되는 인라인 `<script>`나 인라인 이벤트 핸들러가 0개이며, 모든 로직은 외부 파일(`theme-init.js`, `main.js`, `volt-ai.js`, `admin.js`)에 있습니다. `<script type="application/ld+json">`(JSON-LD)은 실행 가능한 스크립트가 아니라 **데이터**라서 `script-src` 적용 대상이 아닙니다. 따라서 "JSON-LD 때문에 `script-src 'unsafe-inline'`이 필요하다"는 기존 설명은 오해이며, 해시/nonce 없이도 제거할 수 있습니다. Cloudflare Insights는 엣지에서 외부 `static.cloudflareinsights.com` 스크립트로 주입되므로 이미 허용 목록에 있습니다.

**Stage A (완료)** — enforce `script-src`에서 `unsafe-inline` 제거:
- enforce CSP의 `script-src`를 `'self' https://static.cloudflareinsights.com`로 전환했습니다(`unsafe-inline` 제거). 관측용 `Content-Security-Policy-Report-Only` 헤더는 역할을 다해 제거했습니다.
- `tests/smoke/csp.spec.js`가 이 정책을 강제 주입한 상태에서 홈·관리자 페이지가 위반 0으로 정상 동작함을 검증합니다(회귀 가드레일). 음성 테스트로 검출 하니스의 동작도 확인했습니다.
- 되돌리려면 `_headers`의 `script-src`에 `'unsafe-inline'`을 다시 추가하면 됩니다(엣지 즉시 반영).

**Stage B (완료)** — enforce `style-src`에서 `unsafe-inline` 제거:
- `main.js`의 동적 인라인 `style="..."` 5곳(임원진 그라데이션, 스트리머 image-position, 공지/함선/일정 색상)을 `data-style-*` 속성으로 바꾸고, `MutationObserver` 기반 적용기(`setupDynamicStyles`)가 렌더 후 **CSSOM**(`el.style`)으로 적용합니다. CSSOM은 CSP `style-src` 적용 대상이 아니라 `unsafe-inline` 없이 동작합니다.
- 인라인 `<style>` 블록 2개는 외부 파일로 분리했습니다: `css/noscript.css`(index.html의 noscript 스플래시 숨김), `css/404.css`(404 페이지 스타일).
- 이로써 저장소에 인라인 `style` 속성/블록이 0개가 되어 enforce `style-src`를 `'self'`로 전환했습니다.
- `tests/smoke/csp.spec.js`가 강화된 `script-src`+`style-src`를 강제 주입한 상태에서 홈·함선·공지·스트리머·임원진·일정·관리자 화면이 위반 0으로 동작함을 검증합니다.
- 되돌리려면 `_headers`의 `style-src`에 `'unsafe-inline'`을 다시 추가하면 됩니다(엣지 즉시 반영).

---

## SEO / 공유 메타

`index.html`에는 다음 메타 정보가 포함되어 있습니다.

- `description`
- `canonical`
- Open Graph title / description / image
- Twitter card / image
- Organization JSON-LD
- FAQPage JSON-LD 동적 삽입
- Event JSON-LD 동적 삽입

공유 이미지는 아래 파일을 사용합니다.

```text
assets/images/og-image.png
```

공유 이미지 변경 시 `og:image`, `twitter:image`, 실제 이미지 파일을 함께 확인합니다.

---

## 접근성 기준

현재 사이트는 다음 접근성 처리를 포함합니다.

- 키보드 포커스 표시
- 모바일 메뉴 focus trap
- 검색 오버레이 dialog 속성
- FAQ `aria-expanded` / `aria-controls`
- 이미지 `alt`
- `prefers-reduced-motion` 대응
- 버튼 `aria-label`

새 기능을 추가할 때는 다음을 지킵니다.

```text
□ 버튼에는 목적이 드러나는 텍스트 또는 aria-label 사용
□ 모달/오버레이는 Escape로 닫기 지원
□ 키보드만으로 조작 가능해야 함
□ 라이트 모드에서도 텍스트 대비 확인
□ 애니메이션은 prefers-reduced-motion을 고려
```

---

## 기술 메모

- 프런트엔드: 프레임워크/번들러 없는 Vanilla HTML / CSS / JavaScript
- 백엔드: Cloudflare Pages Functions(`functions/`), D1 / KV / R2 바인딩
- npm은 개발/테스트용으로만 사용(Playwright). 프런트엔드 런타임 의존성 없음
- 운영 콘텐츠 원본은 D1(`/api/*`), `window.VOLT_DATA`는 폴백/시드 + 정적 콘텐츠
- URL 해시 기반 섹션 라우팅
- `localStorage` 기반 테마 저장(기본 다크)
- `IntersectionObserver` 기반 reveal 애니메이션
- Cloudflare Pages `_headers` 사용

---

## 추천 개발 로드맵

| 우선순위 | 작업 | 목적 |
|---|---|---|
| 1 | 갤러리 이미지 6~8장 등록 | 실제 활동감과 신뢰도 강화 |
| 2 | 갤러리 카테고리 | 이미지가 늘어났을 때 탐색성 개선 |
| 3 | 함선 비교 기능 | 함선 DB를 도구형 기능으로 확장 |
| 4 | 가입 전 체크리스트 | 신규 유저 전환율 개선 |
| 5 | 신규 유저 온보딩 가이드 | Star Citizen 진입장벽 완화 |
| 6 | 공지 고정 / 상세 모달 | 운영 공지 전달력 강화 |
| 7 | Playwright 기본 테스트 | 기능 회귀 방지 |
| 8 | Lighthouse CI | 성능, 접근성, SEO 품질 관리 |
| 9 | CSP 리포트 수집 | 보안 헤더 운영 안정화 |
| 10 | Vite 전환 브랜치 | 장기 유지보수성과 모듈화 개선 |

---

## 작업 시 주의사항

- `data/volt-data.js`는 JavaScript 파일이므로 JSON과 달리 끝 쉼표, 따옴표 오류에 주의합니다.
- 사용자 입력이 들어갈 가능성이 있는 데이터는 `main.js`에서 `escapeHtml()`을 거쳐 출력해야 합니다.
- 외부 링크는 `target="_blank"` 사용 시 `rel="noopener noreferrer"`를 함께 넣습니다.
- Cloudflare Analytics는 자동 설치 정책을 유지합니다.
- 대규모 구조 변경, Vite 전환, 관리자 페이지 도입은 별도 브랜치에서 진행하는 것을 권장합니다.

---

## 라이선스 / 권리

이 저장소의 사이트 코드와 콘텐츠는 VOLT Fleet 운영 목적에 맞춰 관리됩니다. 로고, 이미지, 문구, 함대 운영정책 등 브랜드 자산은 무단 사용하지 않는 것을 원칙으로 합니다.

