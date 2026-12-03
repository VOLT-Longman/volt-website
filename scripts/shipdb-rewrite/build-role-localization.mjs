// ShipDB 재작성 v2 — role KO 지역화 생성기 (PM role 이관)
// 원칙(PM 계약):
//  · 사실원 = canonical role(EN 원문)뿐. KO는 "역할 사실을 바꾸지 않는 UI 번역 계층"이다.
//  · VOLT 수기 role·career 조합·추론 기반 대체 금지. 여기서는 EN role 문자열 자체를 번역만 한다.
//  · canonical에 존재하는 모든 distinct role은 반드시 KO를 가져야 한다(누락 시 실패 = cutover 차단).
// 표기는 한국어 패치(global.ini 의 vehicle_class_* · item_ShipFocus_*)를 따른다. 이 표는 data/canonical/localization-roles.json 과 같은 값이다.
//
//   node scripts/shipdb-rewrite/build-role-localization.mjs
//     → data/canonical/localization-roles.json

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// EN role → KO UI 번역(통제어휘). 사실을 바꾸지 않는 표기 전환만.
const ROLE_KO = {
  'Anti-Air': '대공',
  'Anti-Vehicle': '대차량',
  Boarding: '강습',
  Bomber: '폭격기',
  Combat: '전투',
  Corvette: '콜벳',
  Destroyer: '구축함',
  Dropship: '드랍쉽',
  Expedition: '원정 탐사',
  Frigate: '프리깃',
  Generalist: '다용도',
  Gunship: '건쉽',
  'Heavy Bomber': '중폭격기',
  'Heavy Construction': '대규모 건설',
  'Heavy Dropship': '중드랍쉽',
  'Heavy Fighter': '중전투기',
  'Heavy Fighter / Bomber': '중 전투기 / 폭격기',
  'Heavy Freight': '대규모 화물선',
  'Heavy Gunship': '헤비 건쉽',
  'Heavy Mining': '대규모 채광',
  'Heavy Refueling': '대규모 급유',
  'Heavy Repair': '대규모 수리',
  'Heavy Salvage': '대규모 샐비지',
  'Heavy Science': '대규모 연구',
  'Heavy Tank': '중전차',
  Interceptor: '요격기',
  Interdiction: '요격',
  Industrial: '산업용',
  'Light Fighter': '경전투기',
  'Light Carrier': '경 모함',
  'Light Freight': '소규모 화물',
  'Light Freight / Medium Fighter': '소규모 화물 / 중형 전투기',
  'Light Mining': '소규모 채광',
  'Light Refueling': '소규모 급유',
  'Light Salvage': '소규모 샐비징',
  'Light Science': '소규모 과학',
  'Light Tank': '경전차',
  'Luxury Touring': '럭셔리 투어링',
  Medical: '의료',
  'Medium Data': '중규모 데이터',
  'Medium Fighter': '중형 전투기',
  'Medium Freight': '중규모 화물',
  'Medium Freight / Gun Ship': '중규모 화물 / 건쉽',
  'Medium Mining': '중규모 채광',
  'Medium Repair / Medium Refuel': '중규모 수리 / 중규모 급유',
  'Medium Salvage': '중규모 샐비징',
  Military: '군용',
  Minelayer: '기뢰부설함',
  'Mining / Refining': '채광 / 정제',
  Modular: '모듈식',
  'Multi-Role / Light Carrier': '다목적 / 경 모함',
  Passenger: '인원 수송',
  Pathfinder: '항로 선도기',
  Racing: '레이싱',
  Recovery: '회수',
  Refinery: '정제선',
  Reporting: '보도',
  'Snub Carrier': '초소형기 모함',
  'Snub Fighter': '초소형 전투기',
  'Starter / Light Fighter': '스타터 / 경 전투기',
  'Starter / Light Freight': '스타터 / 소규모 화물',
  'Starter / Light Mining': '스타터 / 소규모 채광',
  'Starter / Light Salvage': '스타터 / 소규모 샐비징',
  'Starter / Pathfinder': '스타터 / 항로 선도기',
  'Stealth Bomber': '스텔스 폭격기',
  'Stealth Fighter': '스텔스 전투기',
  Touring: '여행',
};

const canon = JSON.parse(read('data/canonical/ships-canonical.json'));
const rsiOfficial = JSON.parse(read('data/canonical/ships-rsi-official.json'));
const distinct = [...new Set([
  ...canon.ships.map((ship) => ship.role),
  ...rsiOfficial.records.map((record) => record.rsi?.role),
].filter((role) => role && String(role).trim()))].sort();

const missing = distinct.filter((r) => !ROLE_KO[r]);
if (missing.length) {
  console.error('canonical role에 KO 번역 누락 — 이관 차단:', missing.join(', '));
  process.exit(1);
}
// 표에만 있고 canonical에 없는 잉여 키(데이터 드리프트 감지용, 실패 아님·경고)
const extra = Object.keys(ROLE_KO).filter((r) => !distinct.includes(r));

let commit = 'unknown';
try { commit = execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(); } catch { /* noop */ }

// canonical에 실제 존재하는 role만 방출(잉여 키 제외) — 사실 집합과 1:1.
const roles = {};
for (const r of distinct) roles[r] = ROLE_KO[r];

const out = {
  layer: 'localization-roles',
  note: 'canonical role(EN 원문) → KO UI 번역. 사실원은 canonical role. 여기는 표기 계층일 뿐.',
  generatedFromCommit: commit,
  source: 'ships-canonical.json[].role + ships-rsi-official.json[].rsi.role (distinct)',
  summary: { total: distinct.length, ok: distinct.length, missing: 0, extraUnusedKeys: extra.length },
  roles,
};

mkdirSync(join(ROOT, 'data/canonical'), { recursive: true });
writeFileSync(join(ROOT, 'data/canonical/localization-roles.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`localization-roles.json 생성: distinct role ${distinct.length}, KO 누락 0, 잉여 미사용 키 ${extra.length}`);
