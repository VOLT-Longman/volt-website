import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// js/helper-common.js 는 브라우저 IIFE 다. 순수 함수(돈 읽기 · 숫자와 단위 서식)만 꺼내 쓰려고 최소한의 창 객체를 준다.
function loadHelper(lang = 'ko') {
    const listeners = () => {};
    const media = { matches: false, addEventListener: listeners, removeEventListener: listeners };
    const window = {
        VOLT_I18N: { getLang: () => lang },
        matchMedia: () => media,
        addEventListener: listeners,
        setTimeout,
        location: { hash: '', origin: 'https://example.test', pathname: '/', href: 'https://example.test/' },
    };
    const history = { state: null, pushState() {}, replaceState() {}, back() {}, go() {} };
    const document = { currentScript: { src: 'https://example.test/js/helper-common.js?v=test' }, addEventListener: listeners, querySelector: () => null, querySelectorAll: () => [] };
    vm.runInNewContext(readFileSync(new URL('../../js/helper-common.js', import.meta.url), 'utf8'), { window, document, history, URL, URLSearchParams, console, setTimeout, clearTimeout, AbortController });
    return window.VOLT_HELPER;
}

test('parseMoney reads Korean budget notation', () => {
    const { parseMoney } = loadHelper();
    const cases = [
        ['100만', 1_000_000],
        ['200만원', 2_000_000],
        ['200만 원', 2_000_000],
        ['1억 5천만', 150_000_000],
        ['1억5천만원', 150_000_000],
        ['1억 2000만', 120_000_000],
        ['3만5천', 35_000],
        ['2천5백', 2_500],
        ['1.5억', 150_000_000],
        ['5천', 5_000],
        ['천만', 10_000_000],
        ['1,500,000', 1_500_000],
        ['1 500 000', 1_500_000],
        ['2.5m', 2_500_000],
        ['750k', 750_000],
        ['100만 aUEC', 1_000_000],
        ['１００만', 1_000_000],
        ['0', 0],
    ];
    for (const [input, expected] of cases) assert.equal(parseMoney(input), expected, input);
});

test('parseMoney tells an empty field (null) from an unreadable one (undefined)', () => {
    const { parseMoney } = loadHelper();
    for (const empty of ['', '   ', null, undefined]) assert.equal(parseMoney(empty), null);
    for (const bad of ['abc', '-5', '5만1억', '1억억', '1..5만', '10원만', '1e9']) assert.equal(parseMoney(bad), undefined, bad);
});

test('parseMoney applies the rounding rule it is given', () => {
    const { parseMoney } = loadHelper();
    assert.equal(parseMoney('1.5'), 2);
    assert.equal(parseMoney('1.5', Math.floor), 1);
    assert.equal(parseMoney('0.00015억'), 15_000);
});

test('numbers and their units are joined by a no-break space', () => {
    for (const lang of ['ko', 'en']) {
        const H = loadHelper(lang);
        assert.equal(H.scu(184), '184 SCU');
        assert.equal(H.scu(1234.5, { digits: 1 }), '1,234.5 SCU');
        assert.equal(H.price(12500), '12,500 aUEC');
        assert.match(H.price(1250000, { compact: true }), /^\S+ aUEC$/);
        assert.equal(H.price(12500, { unit: false }), '12,500');
        assert.equal(H.unit('184 SCU · 12,500 aUEC'), '184 SCU · 12,500 aUEC');
        assert.equal(H.unit('SCU 184'), 'SCU 184');
    }
});
