# VOLT design system v2

2026-12 UI 개편 1단계에서 정리한 공용 디자인 기준이다. 테마(검은 바탕, 밝은 글자, VOLT 주황-빨강 강조,
홈 시네마틱 히어로, Noto Sans KR)는 그대로 두고 **토큰 · 공용 컴포넌트 · 내비게이션 · 화면 틀**을 하나로 맞췄다.

- 토큰: `css/styles.css` 맨 위 `:root`
- 공용 층: `css/styles.css` 끝의 `VOLT design system v2 — 공용 층` (A~L 구역)
- 내비게이션: `css/styles.css` `3. Layout - Navigation`, `js/navigation.js`, `index.html`
- 지연 로드 순서(styles → loadout → gear → motion → 화면 CSS)는 그대로다. 새 CSS 파일은 만들지 않았다.

## 1. 원칙

1. **내용이 먼저.** 상자 안의 상자를 만들지 않는다. 구분은 테두리보다 면의 밝기 단계와 여백으로 한다.
2. **강조색은 하나, 두 곳에만.** 주황-빨강은 ① 화면의 주요 실행(primary) ② 현재 위치·선택 표시(막대, 포커스 고리)에만 쓴다.
   자료 값·장식·제목에는 쓰지 않는다. 선택된 칩·세그먼트는 강조색이 아니라 **밝기 반전**으로 표시한다.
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
| 면 | `--surface-0` | `#000` 페이지 |
| | `--surface-1` | `#111113` 가라앉은 면: 표 머리, 빈 상태, 휴대폰 메뉴 바탕 |
| | `--surface-2` | `#19191c` 카드·패널·표 틀 |
| | `--surface-3` | `#222226` 컨트롤(버튼·입력), 카드 안의 줄 |
| | `--surface-4` | `#2d2d32` 컨트롤 hover, 세그먼트의 선택 칸 |
| | `--surface-overlay` | `#1b1b1e` 메뉴 패널·시트·대화상자 |
| | `--surface-scrim` | 대화상자·휴대폰 메뉴 뒤 가림막 |
| 글자 | `--text-1` / `--text-2` / `--text-3` | `#f5f5f7` 본문·제목 / `#c3c3c8` 보조 / `#9a9aa1` 설명·자리표시. 셋 다 `--surface-3` 위에서 AA |
| | `--text-on-accent` / `--text-on-light` | 강조 채움 위 흰 글자 / 밝은 채움(선택 칩) 위 어두운 글자 |
| 선 | `--line-1` / `--line-2` / `--line-3` | 8% 카드·표 가는 선 / 14% 컨트롤 테두리 / 26% hover |
| | `--line-field` / `--line-field-hover` | 38% / 54% **입력칸 테두리 전용**. 입력칸은 테두리가 유일한 단서라 바깥 면과 3:1 이상이어야 한다(`tests/smoke/field-outline.spec.js`). 버튼 · 카드에는 쓰지 않는다 |
| 강조 | `--accent` | `#E8482F` 선·막대·포커스 고리 |
| | `--accent-fill` / `--accent-fill-hover` | `#b73825` / `#982e20` 흰 글자가 올라가는 채움(5.6:1) |
| | `--accent-text` | `#ff7a61` 어두운 면 위의 작은 강조 글자 |
| | `--accent-soft` / `--accent-line` | "포함" 칩 바탕 / 강조 테두리 |
| 의미 | `--success` `--warning` `--danger` `--info` | 값의 뜻(이득·주의·손실·참고). 장식에 쓰지 않는다 |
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
| 체크·라디오·슬라이더 | — | 전부 | `accent-color: var(--accent)`, 20px |
| 세그먼트(화면 안 탭) | — | `.tool-view-links` `.market-tabs` `.missions-tabs` `.fab-tabs` `.gear-tabs` `.mining-tabs` `.tours-tabs` `.starmap-tabs` `.loadout-tabs` | 선택 칸은 `--surface-4` + 가는 테두리. 넘치면 옆으로 민다 |
| 필터 칩 | `.v-chip` | `.ship-filter-btn` `.notice-filter-btn` `.cargo-filter-btn` `.uex-loc-btn` `.fab-chip` `.mining-chip` `.market-chip` `.missions-chip` `.starmap-chip` | 알약 모양. 선택 = 밝은 채움, 포함 = 강조 테두리, 제외 = 점선 + 취소선 |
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
| 함대 | 소개 · 공지 · 일정 · 임원진 · 연혁 · 정책 / 협력함대 · 스트리머 · 갤러리 · FAQ · 공식·외부 도구 · VOLT Comms |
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
- 주황-빨강을 숫자 강조·아이콘 장식·제목에 쓰지 않는다.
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
  강조색은 ① 구성 작업의 "공유 링크 복사" ② 바뀐 줄 · 지금 장착한 후보의 왼쪽 막대 ③ 전력 칸(현재 배분)에만 쓴다. 720px 이하에서는 바로 가기(장비 편집 · 전력 분배 · 장바구니)가 화면 아래에 붙고, 부품 선택 창은 아래 시트 + 옆으로 미는 칩 줄이다.
- **무역(경로 · 다중 경유 · 시세)**: 맨 위 구역 = 내 함선 + 쓸 수 있는 돈(늘 보임) → "내 조건" 칩 줄(누르면 펼침). 결과의 이익은 굵기와 자리로 강조하고 순위 · 화살표 · 이름표는 글자 단계로 둔다. 휴대폰 카드는 핵심 숫자가 맨 위다.
- **휴대폰 목록(채광 · 개인 장비 · 임무 · 제작 · 운송 계약)**: 표의 한 줄을 한 줄 목록 / 낮은 카드로 바꾸고, 한 번에 그리는 수를 줄였다(개인 장비 20 · 임무 15 · 제작 10 · 운송 계약 10). 자세한 값은 줄을 눌러 여는 기존 상세에서 본다.

## 7. 다음 단계에 남긴 것

- 함선DB 목록의 가격 정렬: 인게임 최저 구매가(aUEC)는 목록 칸으로만 보인다. USD 가격 정렬은 2026-07 결정(D4)으로 없앴고, aUEC 정렬은 결정이 필요하다.
- 로드아웃의 함선 선택 목록(함선을 고르기 전 220척)은 나눠 그리지 않는다.
- (4차 마무리에서 일부 정리) `css/styles.css` · `css/loadout.css` 에서 맞는 요소가 없는 규칙과, 같은 선택자가 뒤에서 다시 정해 늘 지는 선언만 지웠다. 선택자가 다른 층(공용 층 `#main-content …`)에 지는 옛 선언은 그대로다: 점검하지 않은 상태에서 이길 수 있어 화면 비교만으로는 증명되지 않는다.

## 8. 3단계(2026-12): 하나의 "내 함선 · 예산", 겹침 창과 뒤로 가기

### 내 함선 · 예산 (공용 선택)

- **저장은 한 곳**: `localStorage` 의 `volt-helper-state-v1` 의 `ship` · `budget`. 무역 계산 파일(`js/trade-engine.js`)의 공용 선택값과 같은 키다.
  첫 화면부터 실리는 `js/journey.js` 의 `VOLT_JOURNEY.context.{get,set,subscribe}` 가 읽고 쓴다. 계산 파일을 받았으면 그 `state` 를 거치고,
  아직이면 같은 키를 직접 읽고 쓴다. "이어서 보기"의 함선(`shipId`)과 "이번 운송 계획"의 사용할 자금(`budget`)은 이 값을 따라간다.
- **어디서 고르든 같다**: 함선DB의 "무역 플래너에서 사용" · "이 함선으로 무역 경로 찾기", 로드아웃에서 고른 함선, 무역 경로 · 시세 · 다중 경유의 입력 줄,
  무역플래너의 운송 함선과 사용할 자금, 머리의 단추. 로드아웃은 다른 화면에서 내 함선이 바뀌었으면 다시 들어올 때 그 함선을 연다.
- **예외 하나**: 내 함선이 채광선이면 무역플래너에서 고른 운송 함선은 내 함선을 바꾸지 않는다(원광 공간은 일반 화물칸이 아니다 — `docs/connected-tools.md`).
  내 함선이 화물칸 없는 함선(전투기 등)이면 플래너가 기억하는 운송 함선은 따로 남고, 화면을 새로 열어도 내 함선을 대신하지 않는다.
- **보는 것만으로는 바뀌지 않는다**: 함선 상세, 함대 보유 현황, 그리고 **링크로 연 로드아웃**(`?loadout=…` — 공유 링크, 빌드 모음의 "로드아웃에서 열기",
  패치 변경 사항의 "로드아웃에서 보기"). 링크로 연 구성은 저장하거나 내 구성을 열 때 비로소 그 함선이 내 함선이 되고, 바뀌면 알림에 적는다.
  보는 동안에는 저장해 둔 구성과 계정 설정(`/api/me/preferences`)도 그대로다(`docs/loadout-editor.md` 의 "링크로 연 구성").
- **머리의 단추** `.v-context[data-context-bar]` (공용 층 T): 화면 머리 오른쪽(720px 이하는 설명 아래 한 줄), 높이 52px, 두 칸(내 함선 = 이름 · 화물칸 / 예산).
  누르면 `#v-context-sheet` 가 열린다 — 넓은 화면은 단추 아래 팝오버, 768px 이하는 아래 시트(`VOLT_HELPER.sheet`). 창은 `js/journey-ui.js` 에 있어 처음 누를 때 받는다.
  지금 보이는 화면의 자리에만 그린다(홈에서는 아무것도 받지 않는다).
- **단추를 두는 화면**: 함선DB · 채광 · 성계지도 · 무역허브. **두지 않는 화면**: 무역 경로 · 시세 · 다중 경유 · 무역플래너 · 로드아웃 —
  같은 값을 화면 안의 입력 줄(로드아웃은 함선 선택)로 이미 보여 주므로 같은 조작을 두 번 두지 않는다.
- 예산 입력은 모두 `VOLT_HELPER.parseMoney` 로 읽는다: `100만`, `1억 5천만`, `200만원`, `2.5m`, `750k`. 읽지 못하면 저장하지 않고 칸 아래에 알린다.

### 무역허브(#hub) = 도구 바로가기

머리(내 함선 · 예산) → 도구 바로가기(상단 메뉴와 같은 묶음: 함선 / 무역 / 활동 / 지도 · AI, 카드마다 이름 + 한 줄 설명. 문구는 메뉴의 `nav.*` · `nav.desc.*` 를 그대로 쓴다)
→ 기존 안내(VOLT-무역허브 소개 · 유의사항). 화면을 추가하면 `index.html` 의 메뉴 두 곳과 `#hub .hub-launch` 를 함께 고친다(`tests/smoke/my-context.spec.js` 가 주소를 맞춰 본다).

### 겹침 창과 뒤로 가기

- 대화상자 · 검색 · 휴대폰 메뉴 · 필터 창(팝오버 · 시트) · 휴대폰 필터 시트 · 로드아웃의 부품 선택 창/상세/장바구니 · 무역플래너의 거점 창은
  열 때 `VOLT_HELPER.overlay(close)` 로 기록 한 칸을 쓴다. 브라우저 '뒤로'는 화면을 떠나기 전에 맨 위 창부터 닫는다.
- 다른 방법(Esc · 닫기 · 바깥)으로 닫으면 `token.done()`. 남은 빈 칸은 다음 창이 다시 쓰고, 창이 없을 때의 '뒤로'는 빈 칸을 건너뛰어 한 번에 이전 화면으로 간다.
  닫을 때 `history.back()` 을 부르지 않는다: 주소에 `#화면` 이 있는 기록 사이를 오가면 브라우저가 초점을 문서로 되돌려, 돌려준 초점을 잃는다.
- 목록 → 상세를 주소로 여는 화면(무역 경로 자세히 · 다중 경유 계획 · 제작 청사진 · 임무)은 `writeHash(…, { push: true, detail: true })` 로 열고
  닫기 단추는 `VOLT_HELPER.closeDetail(section)`(= 뒤로 가기)로 닫는다. 열고 닫기를 되풀이해도 기록이 겹치지 않는다.
- 다시 그리는 화면은 초점을 문서(`<body>`)로 떨어뜨리지 않는다: 같은 단추를 다시 찾아 초점을 돌려준다(로드아웃 `focusMarkOf`, 공지 태그 필터).
- 검색 입력은 한글 조합 중에 목록을 거르지 않는다(`compositionstart`/`compositionend`): "결과 없음"이 깜빡이지 않는다.
- 숫자와 단위(SCU · aUEC)는 줄바꿈 없는 공백(U+00A0)으로 잇는다: `VOLT_HELPER.scu` · `price` · `unit`, 직접 쓰는 문장은 ` `.

## 9. 4차 마무리(2026-12): 전 화면 점검에서 정한 것

색 · 틀은 그대로 두고, 화면 169개 상태 × 5개 너비(1440 · 1024 · 768 · 390 · 360) × 한 · 영을 자동으로 훑어 남은 것을 고쳤다(공용 층 X1 ~ X6, `css/loadout.css` 끝).

- **손가락 자리**: 768px 이하에서는 누를 수 있는 것이 모두 44px 자리를 가진다. 조밀한 36px 단추는 44px 로 커지고, 글자 링크 · 이름 단추는 글자 크기를 그대로 둔 채
  `padding-block: 12px; margin-block: -12px` 로 닿는 자리만 넓힌다(줄 간격은 같다). 크기 계약이 있는 단추(함선 카드의 즐겨찾기)는 `::after { inset: -4px }` 로 넓힌다.
  예외: 로드아웃 전력 눈금(pip, 14px) — 같은 값을 옆의 − / + 와 숫자 칸으로 바꿀 수 있다. 채광 "칸으로 보기"의 세로 머리(18px) — 같은 자료의 목록 보기가 있다.
- **높이 눈금 밖으로 둔 것**: 함선 카드의 실행 단추 48px(`tests/smoke/shipdb-card-actions.spec.js` 계약), 상단 바 안의 언어 단추 30 / 40px, 휴대폰 메뉴 줄 48px, 카드 · 목록 줄처럼 여러 줄을 담는 단추.
- **모서리**: 토큰(8 · 12 · 18 · 26 · 알약) 밖에서 일부러 쓰는 값은 꼬리표 6px, 작은(36px) 컨트롤 · 상단 바 항목 10px, 세그먼트 바깥 14px / 안쪽 칸 11px, 전력 눈금 · 작은 배지 4 ~ 7px, 홈 히어로 카드 20 ~ 24px 이다. 새 값은 더하지 않는다.
- **옆으로 미는 탭 줄**: 고른 탭이 줄 밖에 잘려 있으면 줄만 밀어 보이게 한다(`js/helper-common.js` `revealActiveTabs`, 1024px 이하). 고른 탭이 바뀔 때만 민다.
- **잠김 · 불러오는 중 · 불러오지 못함**: 도구 화면의 `.helper-access`, mount 안의 `role="status"` / `role="alert"` 한 줄도 공용 빈 상태 상자를 쓴다(오류는 왼쪽 막대).
- **글자 대비**: 강조색 글자는 `--accent-text`, 흰 글자가 올라가는 채움은 `--accent-fill` 만 쓴다(`--accent` 는 선 · 막대 · 고리).
- **넘침 가드**: `tests/smoke/ui-finish.spec.js` 가 360px 에서 모든 화면의 옆 넘침(문서와 `body` 둘 다), 휴대폰 44px 자리, 무너지던 줄을 본다.
  `body` 는 `overflow-x: clip` 이라 넘친 내용은 스크롤되지 않고 잘린다 — `document.documentElement.scrollWidth` 만 보면 놓친다.
- **표는 옆으로 민다**: 넓은 표(경로 · 시세 · 장비 · 채광 상세)는 틀 안에서 옆으로 스크롤된다. 태블릿에서 채광 목록은 1200px 이하부터 한 칸(목록 → 상세)이다.
