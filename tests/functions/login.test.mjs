import { createSqliteDb } from './sqlite-d1.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequestPost } from '../../functions/api/admin/login.js';
import { TEST_ENV, createMockKV, jsonRequest } from './helpers.mjs';

function loginRequest(password, ip = '203.0.113.1') {
    const request = jsonRequest('https://volt.ceo/api/admin/login', { body: { password } });
    request.headers.set('CF-Connecting-IP', ip);
    return request;
}

test('로그인: 올바른 비밀번호 → 200 + 세션 쿠키 발급', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: createMockKV() };
    const response = await onRequestPost({ request: loginRequest('correct-password'), env });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    // 세션 쿠키가 첫 번째이고 __Host- 접두사 조건(Secure, Path=/, Domain 없음)을 갖춘다.
    const [sessionCookie, deviceCookie] = response.headers.getSetCookie();
    assert.match(sessionCookie, /^__Host-volt_admin_session=admin\.\d+\.[0-9a-f]{32}\.[0-9a-f]{64}; Path=\/; Max-Age=28800; HttpOnly; Secure; SameSite=Lax$/);
    assert.match(deviceCookie, /^__Host-volt_admin_device=device\.\d+\.[0-9a-f]{32}\.[0-9a-f]{64}; Path=\/; Max-Age=15552000; HttpOnly; Secure; SameSite=Lax$/);
    assert.equal(response.headers.getSetCookie().length, 2);
});

// 전체 실패 한도(15분 30회)는 한 번도 로그인한 적 없는 브라우저끼리만 나눠 쓴다. 외부인이 그 한도를
// 일부러 채워도, 전에 비밀번호로 로그인한 브라우저(서명된 표시 쿠키)는 함께 잠기지 않는다.
async function fillGlobalCeiling(env) {
    for (let attempt = 0; attempt < 30; attempt += 1) {
        assert.equal((await onRequestPost({ request: loginRequest('nope', `198.51.100.${attempt}`), env })).status, 401);
    }
    assert.equal((await onRequestPost({ request: loginRequest('correct-password', '192.0.2.50') , env })).status, 429, '처음 보는 브라우저는 전체 한도에 걸린다');
}

async function deviceCookieFor(env, ip = '203.0.113.1') {
    const response = await onRequestPost({ request: loginRequest('correct-password', ip), env });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie()[1].split(';')[0];
}

function loginWithCookie(password, ip, cookie) {
    const request = loginRequest(password, ip);
    request.headers.set('Cookie', cookie);
    return request;
}

test('로그인: 외부인이 전체 한도를 채워도 전에 로그인한 브라우저의 운영진은 잠기지 않음', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb() };
    const device = await deviceCookieFor(env);
    await fillGlobalCeiling(env);
    // 주소가 바뀌어도(이동통신 등) 표시 쿠키가 있으면 올바른 비밀번호로 들어온다.
    const staff = await onRequestPost({ request: loginWithCookie('correct-password', '203.0.113.77', device), env });
    assert.equal(staff.status, 200);
    // 그 성공은 전체 실패 수를 건드리지 않는다.
    assert.equal((await env.DB.prepare("SELECT count FROM security_limits WHERE key = 'login_fail_global'").first()).count, 30);
});

test('로그인: 표시 쿠키는 권한이 아니며, 쿠키별 5회 한도와 주소별 한도가 그대로 적용됨', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb() };
    const device = await deviceCookieFor(env);
    const id = device.split('.')[2];
    // 표시 쿠키만으로는 관리자 세션이 되지 않는다(세션 쿠키 자리에 넣어도 거부).
    const { isAuthenticated } = await import('../../functions/_shared/auth.js');
    const asSession = (name) => new Request('https://volt.ceo/api/admin/session', { headers: { Cookie: `${name}=${device.split('=')[1]}` } });
    assert.equal(await isAuthenticated(asSession('__Host-volt_admin_session'), env), false);
    assert.equal(await isAuthenticated(asSession('volt_admin_session'), env), false);
    assert.equal(await isAuthenticated(new Request('https://volt.ceo/api/admin/session', { headers: { Cookie: device } }), env), false);
    // 같은 표시 쿠키로 주소를 바꿔 가며 틀려도 15분에 5회까지만 시도할 수 있다.
    for (let attempt = 0; attempt < 5; attempt += 1) {
        assert.equal((await onRequestPost({ request: loginWithCookie('nope', `198.51.100.${attempt}`, device), env })).status, 401);
    }
    assert.equal((await env.DB.prepare('SELECT count FROM security_limits WHERE key = ?').bind(`login_fail_device:${id}`).first()).count, 5);
    const sixth = await onRequestPost({ request: loginWithCookie('correct-password', '198.51.100.200', device), env });
    assert.equal(sixth.status, 429);
    // 쿠키 한도에 걸린 시도는 그 주소의 한도를 쓰지 않는다.
    assert.equal((await env.DB.prepare("SELECT count FROM security_limits WHERE key = 'login_fail:198.51.100.200'").first()).count, 0);
    // 표시 쿠키가 있어도 주소별 5회 잠금은 그대로다.
    const other = await deviceCookieFor(env, '203.0.113.2');
    for (let attempt = 0; attempt < 5; attempt += 1) {
        await onRequestPost({ request: loginRequest('nope', '192.0.2.9'), env });
    }
    assert.equal((await onRequestPost({ request: loginWithCookie('correct-password', '192.0.2.9', other), env })).status, 429);
});

test('로그인: 위조·변조·만료된 표시 쿠키와 비밀번호를 바꾸기 전의 표시 쿠키는 전체 한도를 피하지 못함', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb() };
    const device = await deviceCookieFor(env);
    const [, expires, id, signature] = device.split('=')[1].split('.');
    const { hmac } = await import('../../functions/_shared/auth.js');
    const key = `${env.ADMIN_SESSION_SECRET}\ndevice\n${env.ADMIN_PASSWORD}`;
    const expiredPayload = `device.${Math.floor(Date.now() / 1000) - 1}.${id}`;
    await fillGlobalCeiling(env);
    const bad = [
        `__Host-volt_admin_device=device.${expires}.${'0'.repeat(32)}.${signature}`,
        `__Host-volt_admin_device=device.${Number(expires) + 1}.${id}.${signature}`,
        `__Host-volt_admin_device=device.${expires}.${id}.${'0'.repeat(64)}`,
        `__Host-volt_admin_device=${expiredPayload}.${await hmac(expiredPayload, key)}`,
        `__Host-volt_admin_device=device.${expires}.${id}.${await hmac(`device.${expires}.${id}`, env.ADMIN_SESSION_SECRET)}`,
        `volt_admin_device=${device.split('=')[1]}`,
        '__Host-volt_admin_device=x'
    ];
    for (const [index, cookie] of bad.entries()) {
        const response = await onRequestPost({ request: loginWithCookie('correct-password', `192.0.2.${100 + index}`, cookie), env });
        assert.equal(response.status, 429, cookie.slice(0, 60));
    }
    // 비밀번호를 바꾸면 예전 표시 쿠키는 더 이상 통하지 않는다(새 비밀번호로도 전체 한도에 걸린다).
    const rotated = { ...env, ADMIN_PASSWORD: 'new-password' };
    assert.equal((await onRequestPost({ request: loginWithCookie('new-password', '192.0.2.180', device), env: rotated })).status, 429);
    // 원래 표시 쿠키는 여전히 통한다(위 실패들이 쿠키 한도를 쓰지 않았다).
    assert.equal((await onRequestPost({ request: loginWithCookie('correct-password', '192.0.2.181', device), env })).status, 200);
});

test('로그인: 잘못된 비밀번호 → 401 + 실패 카운트 기록', async () => {
    const kv = createMockKV();
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: kv };
    const response = await onRequestPost({ request: loginRequest('nope'), env });
    assert.equal(response.status, 401);
    // D-4: 공유 rate-limit 모듈 저장 형태({count, resetAt}) — locked 여부는 count>=limit로 매 요청 계산.
    const stored = await env.DB.prepare("SELECT * FROM security_limits WHERE key = 'login_fail:203.0.113.1'").first();
    assert.equal(stored.count, 1);
    assert.equal(typeof stored.reset_at, 'number');
});

test('로그인: 5회 실패 시 잠금 → 이후 올바른 비밀번호도 429', async () => {
    const kv = createMockKV();
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: kv };

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await onRequestPost({ request: loginRequest('nope'), env });
        assert.equal(response.status, 401);
    }
    const stored = await env.DB.prepare("SELECT * FROM security_limits WHERE key = 'login_fail:203.0.113.1'").first();
    assert.equal(stored.count, 5);

    const locked = await onRequestPost({ request: loginRequest('correct-password'), env });
    assert.equal(locked.status, 429);
});

test('로그인: IP별로 잠금이 분리됨', async () => {
    const kv = createMockKV();
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: kv };
    for (let attempt = 0; attempt < 5; attempt += 1) {
        await onRequestPost({ request: loginRequest('nope', '198.51.100.7'), env });
    }
    const otherIp = await onRequestPost({ request: loginRequest('correct-password', '203.0.113.9'), env });
    assert.equal(otherIp.status, 200);
});

test('로그인: 성공한 요청은 실패 카운트에 추가되지 않음', async () => {
    const kv = createMockKV();
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: kv };
    await onRequestPost({ request: loginRequest('nope'), env });
    const success = await onRequestPost({ request: loginRequest('correct-password'), env });
    assert.equal(success.status, 200);
    assert.equal((await env.DB.prepare("SELECT count FROM security_limits WHERE key = 'login_fail:203.0.113.1'").first()).count, 1);
});

test('로그인: 다른 IP들의 실패로 정상 관리자의 새 IP를 잠글 수 없음', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb() };
    for (let attempt = 0; attempt < 25; attempt += 1) {
        const response = await onRequestPost({ request: loginRequest('nope', `198.51.100.${attempt}`), env });
        assert.equal(response.status, 401);
    }
    const response = await onRequestPost({ request: loginRequest('correct-password', '203.0.113.99'), env });
    assert.equal(response.status, 200);
});

test('로그인: 본문이 JSON이 아니어도 500이 아닌 401', async () => {
    const env = { ...TEST_ENV, DB: createSqliteDb(), RATE_LIMIT_KV: createMockKV() };
    const request = new Request('https://volt.ceo/api/admin/login', { method: 'POST', body: 'not-json' });
    const response = await onRequestPost({ request, env });
    assert.equal(response.status, 401);
});
