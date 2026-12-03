# ShipDB 공식 사양 보정 정책

게임 파일이 ShipDB의 기본 사실원이다(2026-11-18 이후). 이 문서는 그 이전에 쓰던 보정 절차의 기록이며, 현재 canonical에는 보정값을 적용하지 않는다(`officialOverrides` 없음).

## 현재 승인 예외

| 함선 | 필드 | 이전 기본값 | 적용값 | 공식 근거 | 확인일 |
| --- | --- | ---: | ---: | --- | --- |
| Crusader Intrepid | cargoScu | 0 SCU | 8 SCU | [RSI Intrepid 소개](https://robertsspaceindustries.com/en/comm-link/transmission/20175-Crusader-Intrepid), [RSI 기술 사양 PDF](https://media.robertsspaceindustries.com/ynrkfgcqcb999/source.pdf) | 2026-07-19 |

실제 보정값과 기계 검증 가능한 출처 메타데이터는 [official-spec-overrides.json](../data/canonical/official-spec-overrides.json)에 있다.

## 추가 절차

1. RSI 공식 도메인의 공개 사양을 확보한다.
2. 충돌하는 필드와 확인일을 기록한다.
3. 허용 필드 목록에 없는 값은 별도의 계약·테스트 승인 없이는 넣지 않는다.
4. canonical 재생성 후, 기본값과 승인 예외 외의 차이가 없는지 CI로 검증한다.
