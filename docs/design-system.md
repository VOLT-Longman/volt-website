# VOLT design system v2

2026-12 UI 개편 1단계에서 정리한 공용 디자인 기준이다. 테마(검은 바탕, 밝은 글자, 홈 시네마틱 히어로, Noto Sans KR)는
그대로 두고 **토큰 · 공용 컴포넌트 · 내비게이션 · 화면 틀**을 하나로 맞췄다.
색은 2026-12 "색 v3"(9장)에서 다시 정했다: 무채색 = Apple 다크 시스템 팔레트, 조작 색 = 시스템 블루, 함대 빨강 = 브랜드 전용.

- 토큰: `css/styles.css` 맨 위 `:root`
- 공용 층: `css/styles.css` 끝의 `VOLT design system v2 — 공용 층` (A~L 구역)
- 내비게이션: `css/styles.css` `3. Layout - Navigation`, `js/navigation.js`, `index.html`
- 지연 로드 순서(styles → loadout → gear → motion → 화면 CSS)는 그대로다. 새 CSS 파일은 만들지 않았다.

## 1. 원칙

1. **내용이 먼저.** 상자 안의 상자를 만들지 않는다. 구분은 테두리보다 면의 밝기 단계와 여백으로 한다.
2. **조작 색은 하나(파랑), 브랜드 색은 따로(함대 빨강).** 파랑(`--accent*`)은 ① 화면의 주요 실행(primary) ② 링크·글자 실행
   ③ 현재 선택·포커스 고리·진행 표시에만 쓴다. 함대 빨강(`--brand*`)은 브랜드 자리(9장의 목록)에만 쓴다.
   둘 다 자료 값·장식·제목에는 쓰지 않는다. 선택된 칩·세그먼트는 색이 아니라 **밝기 반전**으로 표시한다.
3. **컨트롤은 한 가족.** 높이 44px(기본) / 36px(sm, 표 안 등 조밀한 곳) / 52px(lg, 홈·가입 CTA). 누를 수 있는 것은 모두 44px 이상의 자리를 가진다.
4. **색만으로 알리지 않는다.** 현재 위치는 막대, 선택은 채움, 제외는 점선+취소선, 오류는 막대+문장.
5. **움직임은 짧게.** 상태 변화 150ms, 메뉴·시트·대화상자 220~240ms, `prefers-reduced-motion` 에서는 끈다. 홈 히어로 연출(`docs/site-motion.md`)만 예외다.
6. **글래스 효과는 쓰지 않는다.** 2026-07 I-2 결정(`docs/WORK_STATUS.md`)대로 카드·버튼에 유리 질감·광택·블러를 넣지 않는다.
   반투명 블러는 I-1 이전부터 있던 상단 바와 대화상자 뒤 가림막에만 남기고, 블러를 지원하지 않는 브라우저에는 불투명 대체색을 준다.

## 2. 토큰

새 코드는 아래 v2 이름을 쓴다. 예전 이름(`--color-text-primary`, `--surface-card`, `--action-primary`, `--spacing-*` …)은
`:root` 아래쪽에서 v2 로 이어 두었으므로 지우지 않아도 되고, 새로 쓰지도 않는다.

| 종류 | 토큰 | 값 / 쓰임 |
| --- | --- | --- |
| 면 | `--surface-0` | `#000000` 페이지 |
| | `--surface-1` | `#111113` 가라앉은 면: 표 머리, 빈 상태, 휴대폰 메뉴 바탕 |
| | `--surface-2` | `#1c1c1e` 카드·패널·표 틀 (systemGray6) |
| | `--surface-3` | `#2c2c2e` 컨트롤(버튼·입력), 카드 안의 줄 (systemGray5) |
| | `--surface-4` | `#3a3a3c` 컨트롤 hover, 세그먼트의 선택 칸 (systemGray4) |
| | `--surface-5` | `#48484a` 눌림, 선택 칸의 hover, 중립 배지 (systemGray3) |
| | `--surface-overlay` | `#1c1c1e` 메뉴 패널·시트·대화상자 |
| | `--surface-scrim` | 대화상자·휴대폰 메뉴 뒤 가림막 |
| | `--fill-1 … --fill-4` | 면 위에 얹는 반투명 회색(system fill). 꼬리표·안내 상자·hover 바탕 |
| | `--fill-inverse` / `--fill-inverse-hover` | `#ffffff` / `#e5e5ea` 밝기 반전 채움: 선택한 칩, 사진 위 주요 버튼 |
| 글자 | `--text-1` / `--text-2` / `--text-3` | `#ffffff` 본문·제목 / `#c7c7cc` 보조 / `#a3a3aa` 설명·자리표시. 셋 다 `--surface-4` 위까지 AA |
| | `--text-on-accent` / `--text-on-brand` / `--text-on-light` | 파랑 채움 위 / 빨강 채움 위 흰 글자 / 밝은 채움 위 검은 글자 |
| 선 | `--line-1` / `--line-2` / `--line-3` | separator `rgba(84,84,88,.65)` 카드·표 가는 선 / 컨트롤 테두리 / hover. 불투명 대체 `--line-opaque` `#38383a` |
| 조작 | `--accent` | `#0a84ff` 선·막대·포커스 고리·선택 표시·진행 |
| | `--accent-fill` / `--accent-fill-hover` | `#0071e3` / `#0060c7` 흰 글자가 올라가는 채움(4.7:1 / 6.0:1) |
| | `--accent-text` | `#5aa9ff` 어두운 면 위의 링크·글자 실행(`--surface-4` 까지 AA) |
| | `--accent-wash` / `--accent-soft` / `--accent-line` | 10% / 18% / 55%: 선택한 줄 바탕 · "포함" 칩 바탕 · 선택 테두리 |
| 브랜드 | `--brand` | `#E8482F` 워드마크, 메뉴의 현재 위치 막대, 연혁의 선과 점 |
| | `--brand-fill` / `--brand-fill-hover` | `#b73825` / `#982e20` "가입하기"·"지원서 제출" 채움(흰 글자 5.8:1) |
| | `--brand-text` / `--brand-wash` / `--brand-soft` / `--brand-line` | `#ff7a61` 작은 브랜드 글자 / 8% / 14% / 45%(BETA 테두리) |
| 의미 | `--success` `--warning` `--danger` `--info` | `#30d158` `#ffd60a` `#ff453a` `#64d2ff`. 값의 뜻(이득·주의·손실·참고). 각각 `-soft`(바탕) `-line`(테두리)이 있다 |
| | `--danger-text` / `--danger-fill` | `#ff6961` 글자(`--surface-3` 까지 AA) / `#d70015` 흰 글자가 올라가는 채움 |
| 분류 | `--orange` `--teal` `--mint` `--indigo` `--purple` `--pink` `--brown` `--gray` `--gray-2` | 범주를 나눠야 하는 곳(피해 유형 막대, 꼬리표, 범례)에만 |
| 간격 | `--space-1 … --space-16` | 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64px |
| 모서리 | `--radius-xs` 8 / `--radius-sm` 12 / `--radius-md` 18 / `--radius-lg` 26 / `--radius-full` | 꼬리표·안쪽 타일 / 컨트롤·줄 / 카드·패널·표 틀 / 시트·대화상자 / 칩·세그먼트 바깥 |
| | `--radius-control` `--radius-card` `--radius-sheet` | 위 값의 역할 이름. 안쪽일수록 작게(콘센트릭) |
| 높이 | `--control-h-sm` 36 / `--control-h` 44 / `--control-h-lg` 52 | |
| 글자 크기 | `--text-xs` 12 / `--text-sm` 13 / `--text-md` 15 / `--text-body` 17 | 도구 화면 본문은 15, 읽는 글은 17 |
| | `--text-h3` / `--text-h2` / `--text-title` / `--text-display` | `--text-title` 이 모든 화면 제목(h2) 크기다 |
| 그림자 | `--shadow-1` / `--shadow-2` / `--shadow-3` | 눌린 선택 칸 / 메뉴·토스트 / 시트·대화상자 |
| 움직임 | `--dur-1` 150ms / `--dur-2` 220ms / `--ease-out` | |
| 화면 틀 | `--nav-h` 56 / `--page-gutter` / `--page-top` / `--section-gap` | 상단 바 높이 / 좌우 여백(16 → 22 → 3vw) / 화면 위 여백 / 머리와 본문 사이 |
| 층 | `--z-nav` 1000 / `--z-mobile-menu` 1200 / `--z-modal` 1300 | |

숫자 자료는 `font-variant-numeric: tabular-nums`. 큰 라틴 제목은 자간 -0.03em, 한글 본문 줄 높이 1.55~1.6.

## 3. 공용 컴포넌트

공용 층의 선택자는 `#main-content` 로 시작한다. 화면 CSS(`css/<화면>.css`)는 이 파일보다 늦게 로드되지만 클래스 선택자라서
공용 층을 덮지 못한다. **화면 CSS 에는 배치(grid·너비·순서)만 두고, 높이·모서리·색은 공용 층에 맡긴다.**

| 컴포넌트 | 새 코드가 쓸 클래스 | 이미 연결된 기존 클래스(예) | 규칙 |
| --- | --- | --- | --- |
| 버튼 | `.v-btn` + `.is-primary` `.is-quiet` `.is-danger` `.is-sm` `.is-lg` | `.btn` `.routes-btn` `.market-btn` `.tours-btn` `.fab-btn` `.starmap-btn` `.ships-more` … | 44px, 모서리 12px, 기본은 secondary. 한 화면에 primary 는 하나 |
| 입력·선택 | `.v-field` | `#main-content` 안의 `input` `select` `textarea` 전부(로드아웃·지도 캔버스 제외) | 44px, 모서리 12px, `--surface-3`. 폰에서는 16px(확대 방지) |
| 체크·라디오·슬라이더 | — | 전부 | `accent-color: var(--accent)`(파랑), 20px |
| 세그먼트(화면 안 탭) | — | `.tool-view-links` `.market-tabs` `.missions-tabs` `.fab-tabs` `.gear-tabs` `.mining-tabs` `.tours-tabs` `.starmap-tabs` `.loadout-tabs` | 선택 칸은 `--surface-4` + 가는 테두리. 넘치면 옆으로 민다 |
| 필터 칩 | `.v-chip` | `.ship-filter-btn` `.notice-filter-btn` `.cargo-filter-btn` `.uex-loc-btn` `.fab-chip` `.mining-chip` `.market-chip` `.missions-chip` `.starmap-chip` | 알약 모양. 선택 = 밝은 채움, 포함 = 파랑 테두리, 제외 = 점선 + 취소선 |
| 꼬리표 | `.v-tag` | `.routes-tag` `.market-tag` `.missions-tag` `.fab-tag` `.mining-tag` `.ship-tag` `.notice-tag` … | 12px, 모서리 6px. 누를 수 없다. 뜻이 있는 테두리색은 화면 CSS |
| 카드 | `.v-card` | 화면별 `--xx-card` 변수가 `--surface-2` 를 가리킨다 | `--surface-2`, 모서리 18px, 테두리 `--line-1` |
| 표 | — | `.routes-table` `.market-table` `.missions-table` `.fab-table` `.mining-table` `.hauling-table` `.gear-table` | 숫자 오른쪽 정렬·고정폭 숫자, 줄 hover, 1201px 이상에서 머리 고정 |
| 빈·로딩·오류 | `.v-empty` | `.helper-soon` `.routes-empty` `.market-empty` `.fab-empty` `.ships-empty` `.notice-empty` `.uex-empty` … | 가운데 정렬, `--surface-1`, 테두리 없음. 오류는 왼쪽 막대 |
| 대화상자 | — | `.modal-card` `.search-panel` | 모서리 26px. 640px 이하는 아래에서 올라오는 시트 |
| 토스트 | — | `.toast` | `--surface-4`, 모서리 12px |
| "더 보기" | `.v-btn` | `.ships-more` `.missions-more` `.gear-more` `.hauling-more` `.notice-load-more` | secondary 버튼, 목록 아래 가운데 |

### 화면 틀

```html
<section class="section tool-workspace" id="…">
 <div class="section-content">
  <div class="section-header">
   <h2>화면 제목</h2>
   <p>무엇을 하는 화면인지 한 줄</p>
   <a class="section-action v-btn" href="…">선택: 주요 실행 하나</a>
  </div>
  <nav class="tool-view-links">…하위 탭(세그먼트)…</nav>
  <div class="…-app">…</div>
 </div>
</section>
```

- 머리는 모든 화면에서 왼쪽 정렬, 같은 크기(`--text-title`)다. 제목의 `.accent` 는 색을 바꾸지 않는다.
- 읽는 화면(공지·일정·정책·FAQ·마이페이지)은 섹션에 `--section-measure: 920px` 을 주어 머리를 본문 폭에 맞춘다.
- 하위 탭은 머리 바로 아래 첫 줄에 둔다. 첫 필수 입력은 1440×900 과 390×844 에서 스크롤 없이 보여야 한다.

## 4. 내비게이션

| 상단 | 들어 있는 화면 |
| --- | --- |
| 함대 | 소개 · 공지 · 일정 · 임원진 · 연혁 · 정책 / 협력함대 · 스트리머 · 갤러리 · FAQ · VOLT Comms |
| 함선 | 함선DB · 함선 로드아웃 · 개인 장비 |
| 무역 | 무역플래너 · 무역 경로 · 시세 · 무역허브 · 무역가이드 |
| 활동 | 임무 · 채광 · 제작 · 운송 계약 |
| 지도 | 성계지도(바로 가는 링크) |
| VOLT AI | 바로 가는 링크 |

- 묶음 메뉴는 **버튼(`aria-expanded`, `aria-controls`) + 링크 목록**이다. `role="menu"` 는 쓰지 않는다.
- 키보드: 버튼에서 Enter/Space 로 열고 닫기, ↓/↑ 로 열고 첫/마지막 링크, ←/→ 로 옆 묶음, 패널에서 ↑/↓/Home/End, Esc 로 닫고 버튼으로, 초점이 벗어나면 닫힘.
- 현재 화면의 링크는 `aria-current="page"` + 왼쪽 막대, 그 묶음 버튼은 `aria-current="true"` + 아래 막대(`.nav-active`).
- 묶음과 화면의 대응은 `js/navigation.js` 의 `NAV_GROUPS` 한 곳에 있다. 화면을 추가하면 `index.html` 의 데스크톱 패널과 휴대폰 메뉴, `NAV_GROUPS` 를 함께 고친다.
- 1200px 이하에서는 휴대폰 메뉴(오른쪽 시트)를 쓴다. 묶음마다 한 장의 목록, 줄 높이 52px.

## 5. 하지 말 것

- 화면 CSS 에서 버튼·입력·칩의 높이·모서리·배경을 다시 정하지 않는다. 필요한 변형은 공용 층에 추가한다.
- 파랑(조작 색)·함대 빨강(브랜드 색)을 숫자 강조·아이콘 장식·제목에 쓰지 않는다. 함대 빨강을 선택·자료·삭제 표시에 쓰지 않는다.
- CSS·JS 에 색 값(hex·rgb)을 직접 쓰지 않는다. `:root` 토큰을 쓴다(예외는 9장).
- `border-radius` 에 숫자를 직접 쓰지 않는다(`--radius-*`). 간격은 `--space-*`.
- 카드 안에 테두리 있는 카드를 다시 넣지 않는다. 안쪽은 `--surface-3` 면이나 가는 구분선으로 나눈다.
- 인라인 스타일·`style` 속성을 쓰지 않는다(CSP `style-src 'self'`).
- 호버로만 드러나는 정보·실행을 만들지 않는다.

## 6. 2단계(2026-12): 무거운 화면의 구조

공용 층에 더한 것(`css/styles.css` O · Q · S 구역, `js/helper-common.js`):

| 컴포넌트 | 클래스 / 호출 | 규칙 |
| --- | --- | --- |
| 도구막대 세그먼트 | `.v-seg` > `button[aria-pressed]` | 다른 컨트롤과 같은 44px. 선택 칸은 안쪽으로 3px 들어간 `--surface-4` |
| 지울 수 있는 칩 | `.v-chip.is-removable` + `.v-chip-x` | 적용한 필터 하나 = 칩 하나. 사람이 읽는 이름을 쓰고(키를 그대로 보이지 않는다), 누르면 그 필터만 풀린다 |
| 필터 창 | `.v-sheet` + `VOLT_HELPER.sheet(panel, opener)` | 넓은 화면은 단추 아래 팝오버(뒤 화면을 막지 않는다), 768px 이하는 아래 시트(가림막). 초점 가둠 · Esc · 닫으면 단추로 초점. 머리 `.v-sheet-head`, 본문 `.v-sheet-body`, 바닥 `.v-sheet-foot`(초기화 + "N척 보기") |
| 접는 필터의 휴대폰 시트 | `details.v-sheet-details` + `VOLT_HELPER.sheetDone()` | 넓은 화면은 그 자리에서 펼치고, 휴대폰에서는 펼치면 아래 시트. 머리(summary)에 적용한 수를 적는다 |
| 조건 칩 줄 | `summary.helper-condition` > `.helper-cond-chip[data-cond]` | 무역 화면의 "내 조건". 함선 · 예산은 그 위의 늘 보이는 입력 줄에 둔다 |

화면별 결정:

- **함선DB**: 한 번에 24척(`SHIP_PAGE_SIZE`)만 그리고 "N척 중 M척 표시 + 더 보기"로 이어 붙인다. 보기 방식은 카드(넓은 화면 기본) / 한 줄 목록(휴대폰 기본, 56px)이고 고른 값은 `localStorage`(`volt-ship-density`)와 주소(`view`)에 남는다.
  검색 · 필터 · 정렬 · 보기 방식 · 그린 척 수는 `#ships?…` 에 적는다(`docs/helper-tools.md` 3장). 카드에는 `content-visibility` 를 쓰지 않는다: 어림 높이와 실제 높이의 차이가 "더 보기 · 비교 추가" 때 목록이 튀던 원인이었다. 비교함은 목록 아래에 붙어 따라온다(sticky).
- **로드아웃 편집기**: `css/loadout.css` 끝의 "2단계" 층(`#loadout …`)이 최종 모양을 정한다. 컨트롤 44px(줄 안의 실행 36px, 1000px 이하 44px), 모서리 토큰, 선택 = 밝은 면.
  조작 색(파랑)은 ① 구성 작업의 "공유 링크 복사" ② 바뀐 줄 · 지금 장착한 후보의 왼쪽 막대 ③ 전력 칸(현재 배분)에만 쓴다.
  피해 유형 막대는 분류 색(에너지 `--teal` · 물리 `--orange` · 디스토션 `--indigo` · 열 `--warning` · 생화학 `--success` · 기절 `--purple`)이다. 720px 이하에서는 바로 가기(장비 편집 · 전력 분배 · 장바구니)가 화면 아래에 붙고, 부품 선택 창은 아래 시트 + 옆으로 미는 칩 줄이다.
- **무역(경로 · 여러 곳 돌기 · 시세)**: 맨 위 구역 = 내 함선 + 쓸 수 있는 돈(늘 보임) → "내 조건" 칩 줄(누르면 펼침). 결과의 이익은 굵기와 자리로 강조하고 순위 · 화살표 · 이름표는 글자 단계로 둔다. 휴대폰 카드는 핵심 숫자가 맨 위다.
- **휴대폰 목록(채광 · 개인 장비 · 임무 · 제작 · 운송 계약)**: 표의 한 줄을 한 줄 목록 / 낮은 카드로 바꾸고, 한 번에 그리는 수를 줄였다(개인 장비 20 · 임무 15 · 제작 10 · 운송 계약 10). 자세한 값은 줄을 눌러 여는 기존 상세에서 본다.

## 7. 다음 단계에 남긴 것

- 함선DB 목록의 가격 정렬: 인게임 최저 구매가(aUEC)는 목록 칸으로만 보인다. USD 가격 정렬은 2026-07 결정(D4)으로 없앴고, aUEC 정렬은 결정이 필요하다.
- 로드아웃의 함선 고르기 목록(함선을 고르기 전 220척)은 나눠 그리지 않는다.
- `css/styles.css` · `css/loadout.css` 의 옛 규칙(같은 선택자의 여러 번 재정의)은 지우지 않았다. 마지막 층이 덮고 있다.

## 8. 3단계(2026-12): 하나의 "내 함선 · 예산", 겹침 창과 뒤로 가기

### 내 함선 · 예산 (공용 선택)

- **저장은 한 곳**: `localStorage` 의 `volt-helper-state-v1` 의 `ship` · `budget`. 무역 계산 파일(`js/trade-engine.js`)의 공용 선택값과 같은 키다.
  첫 화면부터 실리는 `js/journey.js` 의 `VOLT_JOURNEY.context.{get,set,subscribe}` 가 읽고 쓴다. 계산 파일을 받았으면 그 `state` 를 거치고,
  아직이면 같은 키를 직접 읽고 쓴다. "이어서 보기"의 함선(`shipId`)과 "이번 운송 계획"의 사용할 자금(`budget`)은 이 값을 따라간다.
- **어디서 고르든 같다**: 함선DB의 "무역 플래너에서 사용" · "이 함선으로 무역 경로 찾기", 로드아웃에서 연 함선, 무역 경로 · 시세 · 여러 곳 돌기의 입력 줄,
  무역플래너의 운송 함선과 사용할 자금, 머리의 단추. 로드아웃은 다른 화면에서 내 함선이 바뀌었으면 다시 들어올 때 그 함선을 연다.
- **예외 하나**: 내 함선이 채광선이면 무역플래너에서 고른 운송 함선은 내 함선을 바꾸지 않는다(원광 공간은 일반 화물칸이 아니다 — `docs/connected-tools.md`).
  함선 상세를 보는 것만으로는 내 함선이 바뀌지 않는다.
- **머리의 단추** `.v-context[data-context-bar]` (공용 층 T): 화면 머리 오른쪽(720px 이하는 설명 아래 한 줄), 높이 52px, 두 칸(내 함선 = 이름 · 화물칸 / 예산).
  누르면 `#v-context-sheet` 가 열린다 — 넓은 화면은 단추 아래 팝오버, 768px 이하는 아래 시트(`VOLT_HELPER.sheet`). 창은 `js/journey-ui.js` 에 있어 처음 누를 때 받는다.
  지금 보이는 화면의 자리에만 그린다(홈에서는 아무것도 받지 않는다).
- **단추를 두는 화면**: 함선DB · 채광 · 성계지도 · 무역허브. **두지 않는 화면**: 무역 경로 · 시세 · 여러 곳 돌기 · 무역플래너 · 로드아웃 —
  같은 값을 화면 안의 입력 줄(로드아웃은 함선 고르기)로 이미 보여 주므로 같은 조작을 두 번 두지 않는다.
- 예산 입력은 모두 `VOLT_HELPER.parseMoney` 로 읽는다: `100만`, `1억 5천만`, `200만원`, `2.5m`, `750k`. 읽지 못하면 저장하지 않고 칸 아래에 알린다.

### 무역허브(#hub) = 도구 바로가기

머리(내 함선 · 예산) → 도구 바로가기(상단 메뉴와 같은 묶음: 함선 / 무역 / 활동 / 지도 · AI, 카드마다 이름 + 한 줄 설명. 문구는 메뉴의 `nav.*` · `nav.desc.*` 를 그대로 쓴다)
→ 기존 안내(무역허브란? · 유의사항). 화면을 추가하면 `index.html` 의 메뉴 두 곳과 `#hub .hub-launch` 를 함께 고친다(`tests/smoke/my-context.spec.js` 가 주소를 맞춰 본다).

### 겹침 창과 뒤로 가기

- 대화상자 · 검색 · 휴대폰 메뉴 · 필터 창(팝오버 · 시트) · 휴대폰 필터 시트 · 로드아웃의 부품 선택 창/상세/장바구니 · 무역플래너의 거점 창은
  열 때 `VOLT_HELPER.overlay(close)` 로 기록 한 칸을 쓴다. 브라우저 '뒤로'는 화면을 떠나기 전에 맨 위 창부터 닫는다.
- 다른 방법(Esc · 닫기 · 바깥)으로 닫으면 `token.done()`. 남은 빈 칸은 다음 창이 다시 쓰고, 창이 없을 때의 '뒤로'는 빈 칸을 건너뛰어 한 번에 이전 화면으로 간다.
  닫을 때 `history.back()` 을 부르지 않는다: 주소에 `#화면` 이 있는 기록 사이를 오가면 브라우저가 초점을 문서로 되돌려, 돌려준 초점을 잃는다.
- 목록 → 상세를 주소로 여는 화면(무역 경로 자세히 · 여러 곳 돌기 계획 · 제작 설계도 · 임무)은 `writeHash(…, { push: true, detail: true })` 로 열고
  닫기 단추는 `VOLT_HELPER.closeDetail(section)`(= 뒤로 가기)로 닫는다. 열고 닫기를 되풀이해도 기록이 겹치지 않는다.
- 다시 그리는 화면은 초점을 문서(`<body>`)로 떨어뜨리지 않는다: 같은 단추를 다시 찾아 초점을 돌려준다(로드아웃 `focusMarkOf`, 공지 태그 필터).
- 검색 입력은 한글 조합 중에 목록을 거르지 않는다(`compositionstart`/`compositionend`): "결과 없음"이 깜빡이지 않는다.
- 숫자와 단위(SCU · aUEC)는 줄바꿈 없는 공백(U+00A0)으로 잇는다: `VOLT_HELPER.scu` · `price` · `unit`, 직접 쓰는 문장은 ` `.

## 9. 색 v3 (2026-12): Apple 다크 시스템 무채색 + 시스템 블루 + 함대 빨강

소유자 지시: "색깔도 좀 더 애플스럽게, 대신 우리 함대의 빨간색은 조금 남겨놓고". 색만 바꿨다(배치 · 간격 · 글자 크기 · 마크업 · 동작은 그대로).

### 규칙

- **무채색**: 바탕 `#000`, 면은 systemGray 계열(`#1c1c1e` → `#2c2c2e` → `#3a3a3c` → `#48484a`), 글자는 `#fff` / `#c7c7cc` / `#a3a3aa`, 선은 separator.
  따뜻한(갈색 · 주황 기운) 회색, 색이 든 테두리 · 번짐(glow) · 색 그림자는 쓰지 않는다. 그림자는 검정만 쓴다.
- **조작 색 = 시스템 블루**(`--accent*`): 링크 · 글자 실행, 포커스 고리, 체크 · 라디오 · 슬라이더 · 진행 막대, 글자 선택(`::selection`), "포함" 칩, 선택한 줄의 막대, 주요 실행 버튼.
- **주요 실행 버튼 규칙(하나)**: 채운 primary 는 `--accent-fill`(파랑) + 흰 글자다. 예외는 둘뿐이다.
  ① 가입 실행("가입하기" 상단 · 휴대폰 메뉴, 가입 화면의 "지원서 제출")은 `--brand-fill`(함대 빨강).
  ② 사진 위의 주요 버튼(홈 히어로 "가입하기", 홈 아래 가입 안내)은 기존대로 흰 채움(`--fill-inverse`).
- **함대 빨강이 남는 곳**(`--brand*`, 이 밖에는 쓰지 않는다):
  상단 · 바닥 · /guide/ 의 VOLT 워드마크와 로고 그림 / "가입하기" · "지원서 제출" / 메뉴의 현재 위치 막대(상단 묶음 아래, 패널 · 휴대폰 메뉴의 왼쪽) /
  BETA 꼬리표의 테두리 / 가입 화면의 단계 번호 / 소개의 "VOLT란?" 왼쪽 막대 / 연혁의 선 · 점 · 날짜 / 첫 로딩 막대 · 로고 그림 대체 칸.
  홈은 상단 바 말고는 빨강을 쓰지 않는다(히어로 사진의 함선이 브랜드 장면이다). 숨겨 둔 옛 홈 장식(`.landing-kicker` 등)도 `--brand*` 를 가리킨다.
  선택 · 자료 강조 · 삭제에는 쓰지 않는다.
- **의미 색**: 이득 `--success`, 주의 `--warning`, 손실 · 오류 · 삭제 `--danger`(글자는 `--danger-text`), 참고 `--info`. 색만으로 알리지 않는다(▲▼ · 막대 · 점선 · 문장).
  삭제 실행(`.v-btn.is-danger`)은 **테두리 + 옅은 바탕 + 글자**이고, 브랜드 CTA 는 **꽉 찬 채움**이라 모양으로도 구분된다.
- **3D 장면(성계지도 · 개인 장비 보기)과 사진**은 색을 바꾸지 않는다. 지도 범례 · 표지(`.starmap-key`, `.starmap-label`, `--sm-mark` · `--sm-route` · `--sm-measure`)는 장면의 색과 맞춰야 하므로 값을 직접 둔다.

### 토큰 구조

- `--accent*`(조작)와 `--brand*`(브랜드)는 따로 있는 두 가족이다. 예전 이름은 `:root` 아래쪽에서 이어 둔다:
  `--volt-orange` → `--brand`, `--volt-orange-light` → `--brand-text`, `--volt-orange-dark` → `--brand-fill`, `--volt-orange-glow` → `--brand-soft`,
  `--action-primary` → `--accent-fill`, `--color-border-accent` → `--line-3`, `--color-text-secondary` → `--text-3`.
- 화면 CSS 의 변수(`--rt-ok`, `--mk-up`, `--ms-gain`, `--lo-up`, `--to-good` …)는 의미 토큰을 가리킨다.
- `admin/admin.css` 와 `css/404.css` 는 본 사이트 CSS 를 싣지 않으므로 같은 값을 자기 `:root` 에 둔다. 값을 바꾸면 세 곳을 함께 고친다.
- JS 에 남은 색: `js/schedule.js` 의 일정 상태 색(의미 토큰과 같은 값), `js/motion.js` 의 바뀐 줄 반짝임(조작 색), `js/gear.js` 의 실루엣 그라데이션(회색),
  `js/starmap-viewer.js` · `js/gear-viewer.js` 의 3D 장면 색(바꾸지 않음).
- `<meta name="theme-color">` 와 `manifest.json` 의 `theme_color` · `background_color` 는 `#000000` 이다(아이콘 그림은 그대로).

### 대비(주요 글자 · 면)

| 글자 | `#000` | `--surface-2` | `--surface-3` | `--surface-4` |
| --- | --- | --- | --- | --- |
| `--text-1` `#ffffff` | 21.0 | 17.0 | 13.9 | 11.4 |
| `--text-2` `#c7c7cc` | 12.5 | 10.1 | 8.3 | 6.7 |
| `--text-3` `#a3a3aa` | 8.4 | 6.8 | 5.6 | 4.5 |
| `--color-text-tertiary` `#98989f` | 7.3 | 5.9 | 4.9 | 4.0(쓰지 않는다) |
| `--accent-text` `#5aa9ff` | 8.6 | 6.9 | 5.7 | 4.6 |
| `--danger-text` `#ff6961` | 7.5 | 6.0 | 4.9 | 4.0(쓰지 않는다) |
| `--success` `#30d158` | 10.4 | 8.4 | 6.9 | 5.6 |
| `--warning` `#ffd60a` | 14.9 | 12.1 | 9.9 | 8.0 |

채움 위의 흰 글자: `--accent-fill` 4.7 · `--accent-fill-hover` 6.0 · `--brand-fill` 5.8 · `--danger-fill` 5.4. 포커스 고리 `--accent` 는 `#000` 에서 5.8, `--surface-4` 에서 3.1(비글자 3:1 이상).
시스템 블루 원색(`#0a84ff`)은 흰 글자 3.7:1 이라 채움에 쓰지 않고, systemRed 원색(`#ff453a`)은 `--surface-3` 에서 4.1:1 이라 글자에 쓰지 않는다(AA 가 원색보다 먼저다).

### 파랑 없이 쓰려면(비교안 B)

조작 색을 흰색 · 밝은 회색으로 바꾸는 것은 `:root` 의 아래 값만 바꾸면 된다(`admin/admin.css` · `css/404.css` 는 같은 이름의 값을 따로 바꾼다).

```css
--accent: #ffffff;  --accent-fill: #ffffff;  --accent-fill-hover: #e5e5ea;  --text-on-accent: #000000;
--accent-text: #ffffff;  --accent-wash: rgba(255,255,255,.08);  --accent-soft: rgba(255,255,255,.16);  --accent-line: rgba(255,255,255,.6);
--selection: rgba(255,255,255,.3);
```
