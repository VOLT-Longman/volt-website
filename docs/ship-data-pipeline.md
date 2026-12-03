# 함선 데이터 소스 운영 방식

공개 ShipDB는 **248척 = 게임 파일 canonical 221척 + RSI 공식 27척**입니다.
소유자 결정(2026-11-18)으로 함선 사양은 설치된 게임 파일에서만 만들며, 다른 팬 사이트의 자료·API·코드는 쓰지 않습니다.
예전 외부 동기화 코드와 보관 자료는 2026-12-03에 저장소에서 삭제했습니다.

## 계층

1. **게임 파일 canonical (221척)** — `data/canonical/ships-canonical.json` (`"source": "game-files"`)
   - 입력: 게임 캐시(`Game2.dcb`·`build.json`·P4K XML), 한국어 패치, `data/canonical/ship-identities.json`(id ↔ 게임 클래스),
     `data/external/rsi/ship-release-status.json`(출시 상태), `data/external/uex/ship-market.json`(구매·렌탈 가격)
   - 내용: 제조사·역할·크기·플랫폼·승무원·화물·HP·시장(구매/렌탈) 등
2. **RSI 공식 카탈로그 (27척)** — `data/canonical/ships-rsi-official.json`
   - 사실원: RSI 공식 Ship Matrix 스냅샷(`data/external/rsi/official-ship-matrix.json`)
   - RSI가 제공하지 않는 게임플레이 값은 추정하지 않습니다(계약 테스트로 강제).
3. **표시 계층** — `presentation-ships.json`(영문 표시명·공식 URL)·`localization-ships.json`(한국어 패치 기준 KO 이름·설명)·
   `localization-roles.json`(역할 KO)·`ship-filter-taxonomy.json`(규모·플랫폼/역할 태그).
   사실을 바꾸지 않는 표기·번역·분류만 담습니다.
4. **운영 계층** — `operational-ships.json`(생성 시각), D1 `ship_overrides`(표시명·숨김 등 운영 수정값).

`data/volt-data.js`의 ships 배열은 삭제됐습니다. 해당 파일에는 임원진·연혁 등 비함선 섹션만 남아 있습니다.

## 다시 만드는 방법

```bash
npm run shipdb:canonical:build      # 게임 파일 → canonical·표시 계층·필터 분류·manifest
npm run shipdb:canonical:manifest   # JSON을 손으로 고쳤을 때 manifest 해시만 다시 계산
```

게임 캐시와 한국어 패치가 설치된 PC에서만 전체 재생성이 됩니다. 자세한 절차는 `OPERATIONS_RUNBOOK.md` 7절을 따릅니다.

### 새 함선 추가

새 함선은 자동으로 추가되지 않습니다. `data/canonical/ship-identities.json`에 id와 게임 클래스를 직접 추가한 뒤 다시 생성하고,
표시명·검색어·사진(`data/ship-imagery.json`)도 함께 준비합니다. 영구 제외 목록은 `functions/_shared/ship-catalog-policy.js`입니다.
동결된 재작성 기준선(`tests/fixtures/shipdb-rewrite-baseline.json`, 시험 전용)은 수정하지 않으며, 공개 ID 계약은
`data/shipdb-rewrite/canonical-contract.mjs`와 `tests/functions/shipdb-canonical-contract.test.mjs`가 강제합니다.

## 현재 적용 원칙

- canonical에는 `priceUsd`·VOLT 수기 `focus`/`tags`/`crew` 같은 레거시 필드를 넣지 않습니다(계약 테스트가 차단).
- RSI 공식 27척은 별도 카탈로그로 유지하며, 비교·무역플래너 대상에 섞지 않습니다.
- 한국어 이름·설명은 게임 안 한국어 패치 문구를 따릅니다.
- 삭제된 레거시 경로(`sync-rsi-ship-matrix`·`sync-ship-prices`·`normalize-ship-database`·`build-ship-database`·
  `build-ship-en`·`ship-prices-usd.json`, 외부 동기화 스크립트·보관 자료)는 재도입하지 않습니다.
