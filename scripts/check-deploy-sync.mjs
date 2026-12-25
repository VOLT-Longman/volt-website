// 배포 동기화 점검: 라이브(volt-fleet.com)이 저장소 HEAD의 캐시 버전을 서빙하는지 확인한다.
//
// 왜 별도 스크립트인가: Cloudflare 봇 챌린지 때문에 CI/샌드박스에서는 라이브를 못 긁는다.
// 라이브에 정상 접근 가능한 환경(운영자 PC 등)에서 한 줄로 실행해 동기화를 확인하는 용도다.
//
// 사용법:
//   node scripts/check-deploy-sync.mjs                 # https://www.volt-fleet.com 기준
//   node scripts/check-deploy-sync.mjs https://staging.example.com
//
// 종료 코드: 확인 성공 0 / 버전 불일치 또는 배포 대기 1 / 확인 불가·배포 실패 2.
// VOLT_VERIFY_PAGES_SHA 가 있으면(Deploy Verify) ?v= 일치만으로 성공하지 않고, 운영 Pages 주소의
// X-VOLT-Production-Commit 이 그 커밋과 같아야 성공한다.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_ORIGIN } from '../functions/_shared/site-address.js';
import { checkPagesDeployment } from './check-pages-deployment.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 저장소 기준 버전: sw.js의 CACHE_VERSION이 단일 진실원본(update-cache-version.js가 일괄 갱신).
function readRepoVersion() {
  const sw = readFileSync(path.join(root, 'sw.js'), 'utf8');
  const match = sw.match(/const CACHE_VERSION = '([^']+)';/);
  if (!match) throw new Error('sw.js에서 CACHE_VERSION을 찾지 못했습니다.');
  return match[1];
}

// 라이브 index.html에서 에셋 ?v= 쿼리를 모아 고유 버전 집합을 만든다.
function extractLiveVersions(html) {
  const set = new Set();
  for (const [, ver] of html.matchAll(/(?:src|href)="[^"]+\?v=([\w.-]+)"/g)) set.add(ver);
  return set;
}

function looksLikeBotChallenge(html) {
  return /Just a moment|cf-mitigated|challenges\.cloudflare\.com/i.test(html);
}

export async function checkDeploySync({ targetBase = SITE_ORIGIN, pagesSha, fetchImpl = fetch } = {}) {
  const repoVersion = readRepoVersion();
  console.log(`저장소 기준(sw.js CACHE_VERSION): ${repoVersion}`);
  console.log(`라이브 대상: ${targetBase}/`);

  let res;
  let html;
  try {
    res = await fetchImpl(`${targetBase}/`, {
      headers: { Accept: 'text/html', 'User-Agent': 'volt-deploy-sync-check' },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    html = await res.text();
  } catch (error) {
    console.error(`\n⚠️  라이브에 접근하지 못했습니다(네트워크 오류): ${error.message}`);
    console.error('   라이브에 접근 가능한 네트워크에서 다시 실행하세요.');
    return 2;
  }

  if (targetBase === SITE_ORIGIN && pagesSha
      && !res.redirected && res.status === 403 && res.headers.get('cf-mitigated') === 'challenge') {
    if (await checkPagesDeployment(pagesSha, fetchImpl)) {
      console.log(`::warning::Cloudflare가 운영 배포를 확인했습니다 (${pagesSha}). 봇 차단으로 운영 주소의 HTML 버전은 직접 확인하지 못했습니다.`);
      return 0;
    }
    console.log('같은 커밋의 Cloudflare 운영 배포 완료 기록을 기다립니다.');
    return 1;
  }
  if (looksLikeBotChallenge(html)) {
    console.error(`\n⚠️  확인 불가: 라이브가 Cloudflare 봇 챌린지를 반환했습니다(status ${res.status}).`);
    console.error('   실제 브라우저가 있는 운영자 PC에서 실행하거나, 페이지 소스에서 ?v= 를 직접 확인하세요.');
    return 2;
  }

  if (!res.ok) {
    console.error(`라이브 확인 실패: HTTP ${res.status}`);
    return 2;
  }

  const liveVersions = extractLiveVersions(html);
  if (liveVersions.size === 0) {
    console.error('\n⚠️  확인 불가: 라이브 HTML에서 ?v= 버전 쿼리를 찾지 못했습니다.');
    return 2;
  }

  const liveList = [...liveVersions].sort();
  console.log(`라이브 에셋 버전: ${liveList.join(', ')}`);

  const allMatch = liveVersions.size === 1 && liveVersions.has(repoVersion);
  if (allMatch) {
    // 같은 ?v= 는 "이 커밋이 배포됐다"는 증거가 아니다: 캐시 버전을 올리지 않은 커밋이면
    // 이전 배포도 같은 값을 보여 준다(Pages 빌드가 실패·시간 초과해도 녹색이 됨).
    // 배포 검증(VOLT_VERIFY_PAGES_SHA)에서는 운영 빌드가 알려 주는 커밋까지 정확히 대조한다.
    const verifyCommit = targetBase === SITE_ORIGIN && Boolean(pagesSha);
    if (verifyCommit && !(await checkPagesDeployment(pagesSha, fetchImpl))) {
      console.log(`캐시 버전(${repoVersion})은 같지만 운영 배포 커밋(X-VOLT-Production-Commit)이 아직 ${pagesSha} 가 아닙니다. 배포를 기다립니다.`);
      return 1;
    }
    console.log(`\n✅ 동기화 일치: 라이브가 ${repoVersion} 을 서빙 중입니다.${verifyCommit ? ` 운영 배포 커밋 ${pagesSha} 확인.` : ''}`);
    return 0;
  }

  console.error('\n❌ 동기화 불일치.');
  if (!liveVersions.has(repoVersion)) {
    console.error(`   라이브에 저장소 버전(${repoVersion})이 없습니다 — 배포 미반영 또는 캐시 지연 가능.`);
  }
  if (liveVersions.size > 1) {
    console.error('   라이브 에셋 버전이 섞여 있습니다 — 부분 캐시 무효화/배포 진행 중일 수 있습니다.');
  }
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await checkDeploySync({ targetBase: process.argv[2]?.replace(/\/+$/, ''), pagesSha: process.env.VOLT_VERIFY_PAGES_SHA });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
