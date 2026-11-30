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
- 주황-빨강을 숫자 강조·아이콘 장식·제목에 쓰지 않는다.
- `border-radius` 에 숫자를 직접 쓰지 않는다(`--radius-*`). 간격은 `--space-*`.
- 카드 안에 테두리 있는 카드를 다시 넣지 않는다. 안쪽은 `--surface-3` 면이나 가는 구분선으로 나눈다.
- 인라인 스타일·`style` 속성을 쓰지 않는다(CSP `style-src 'self'`).
- 호버로만 드러나는 정보·실행을 만들지 않는다.

## 6. 다음 단계에 남긴 것

- 화면별 구조 개편(함선DB 목록 밀도·페이지 나눔, 무역 화면, "내 함선 / 예산" 공통 바)은 2·3단계다.
- 로드아웃 편집기는 자체 조밀한 작업대 배치를 유지한다. 색·선 변수(`--lo-*`)만 v2 토큰으로 이었고, 컨트롤 높이와 모서리(`--lo-radius`)는 그대로다.
- `css/styles.css` 의 화면별 옛 규칙(같은 선택자의 여러 번 재정의)은 지우지 않았다. 공용 층이 덮고 있으므로 화면을 개편할 때 함께 정리한다.
