import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// js/cargo-fit.js 는 브라우저 IIFE 다. 계산(check · parseMix · formatMix)은 화면 없이 돈다 — 빈 창 객체만 주고 꺼내 쓴다.
// 함선 화물칸과 상자 모양은 진짜 자료(data/trade/cargo.json, world.json)를 쓴다.
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(read('js/cargo-fit.js'), { window, document: {} });
const FIT = window.VOLT_CARGO_FIT;
const cargo = JSON.parse(read('data/trade/cargo.json'));
const world = JSON.parse(read('data/trade/world.json'));
const options = { boxes: world.boxes };
const ship = (id) => {
    const found = cargo.ships.find((item) => item.id === id);
    assert.ok(found, `ship ${id} is in cargo.json`);
    return found;
};
const check = (id, mix, extra) => FIT.check(ship(id), mix, { ...options, ...extra });

test('mix address value: read, write, ignore junk', () => {
    assert.deepEqual({ ...FIT.parseMix('1x4,8x2,32x1') }, { 1: 4, 8: 2, 32: 1 });
    assert.equal(FIT.formatMix({ 32: 1, 1: 4, 8: 2, 2: 0 }), '1x4,8x2,32x1');
    assert.equal(FIT.formatMix(FIT.parseMix('8x2,8x3')), '8x5');
    assert.equal(FIT.formatMix(FIT.parseMix('3x4,abc,16x,x2,64x1,<b>,-1x2')), '');
    assert.equal(FIT.formatMix(FIT.parseMix('1x999,1x999')), '1x999');
    assert.equal(FIT.mixTotal(FIT.parseMix('1x4,8x2,32x1')), 52);
});

test('the box shapes in world.json match their SCU', () => {
    for (const size of FIT.SIZES) {
        const box = world.boxes.find((item) => item.scu === size);
        assert.ok(box, `${size} SCU box shape`);
        assert.equal(box.cells[0] * box.cells[1] * box.cells[2], size);
    }
});

test('unknown: hold dimensions are not in the game data', () => {
    const result = check('ursa', { 1: 1 });
    assert.equal(result.verdict, 'unknown');
    assert.equal(result.reason, 'no-data');
    assert.equal(FIT.check(null, { 1: 1 }, options).verdict, 'unknown');
});

test('no: a ship without a cargo grid', () => {
    const result = check('85x', { 1: 1 });
    assert.equal(result.verdict, 'no');
    assert.equal(result.reason, 'no-hold');
});

test('no: the largest box is over the limit of every grid', () => {
    const result = check('100i', { 4: 1 }); // 2 SCU, 1 SCU boxes only
    assert.equal(result.verdict, 'no');
    assert.equal(result.reason, 'box-too-big');
    assert.equal(result.box, 4);
    assert.equal(result.limit, 1);
});

test('no: total SCU over the hold', () => {
    const result = check('300i', { 2: 5 }); // 8 SCU hold
    assert.equal(result.verdict, 'no');
    assert.equal(result.reason, 'over-capacity');
    assert.equal(result.over, 2);
});

test('no: a hold that only takes 32 SCU boxes refuses small boxes', () => {
    const result = check('hull-c', { 1: 1 });
    assert.equal(result.verdict, 'no');
    assert.equal(result.reason, 'box-too-small');
    assert.equal(check('hull-c', { 32: 144 }).verdict, 'yes');
});

test('no: not enough room in the grids that take the big boxes', () => {
    // 8 SCU 구역(8 SCU 상자까지) + 4 SCU 구역(1 SCU 상자만). 2 SCU 상자 5개 = 10 SCU 는 총량(12)보다 적지만 큰 구역(8)에 다 못 들어간다.
    const made = { scu: 12, g: [{ c: [2, 2, 2], max: [2, 2, 2], box: 8 }, { c: [1, 4, 1], max: [1, 1, 1], box: 1 }] };
    const result = FIT.check(made, { 2: 5 }, options);
    assert.equal(result.verdict, 'no');
    assert.equal(result.reason, 'big-box-room');
    assert.equal(result.need, 10);
    assert.equal(result.room, 8);
    assert.equal(FIT.check(made, { 2: 4, 1: 4 }, options).verdict, 'yes');
});

test('yes: only when every box was actually placed', () => {
    const full = check('300i', { 2: 4 });
    assert.equal(full.verdict, 'yes');
    assert.equal(full.free, 0);
    assert.deepEqual([...full.used], [8]);
    assert.equal(check('300i', { 1: 8 }).verdict, 'yes');
    // 400i: 3×7×2 칸. 16 SCU(2×4×2) 하나와 8 SCU(2×2×2) 하나는 놓인다.
    assert.equal(check('400i', { 16: 1, 8: 1 }).verdict, 'yes');
    assert.equal(check('c2-hercules', { 32: 20 }).verdict, 'yes');
});

test('unsure: volume is left but nothing stacks (never reported as fits)', () => {
    // 400i: 16 SCU 상자 둘(32 SCU)은 부피(42 SCU)로는 들어가지만 3×7 바닥에는 나란히도 앞뒤로도 놓이지 않는다.
    const result = check('400i', { 16: 2 });
    assert.equal(result.verdict, 'unsure');
    assert.equal(result.reason, 'no-layout');
    assert.equal(result.free, 10);
});

test('maybe: fits only with a turn the data cannot confirm', () => {
    // polaris: 한도 [2,2,8] 이 구역 높이(4칸)보다 길다 — 축 그대로는 32 SCU 상자가 놓이지 않는다 (cargo.json unknown 항목).
    const result = check('polaris', { 32: 1 });
    assert.equal(result.verdict, 'maybe');
    assert.equal(result.reason, 'needs-turning');
});

test('maybe: total only (contract says "at least N SCU"), and box shapes missing', () => {
    const only = check('c2-hercules', {}, { total: 100, maxBox: 8 });
    assert.equal(only.verdict, 'maybe');
    assert.equal(only.reason, 'total-only');
    assert.equal(check('c2-hercules', {}, { total: 700, maxBox: 8 }).reason, 'over-capacity');
    assert.equal(check('100i', {}, { total: 2, maxBox: 8 }).reason, 'box-too-big');
    const shapeless = FIT.check(ship('300i'), { 2: 1 }, {});
    assert.equal(shapeless.verdict, 'maybe');
    assert.equal(shapeless.reason, 'no-box-shape');
});

test('every real ship: verdicts are consistent with the grid volumes', () => {
    const mixes = [{ 1: 4, 8: 2, 32: 1 }, { 16: 2 }, { 8: 12 }, { 24: 3 }, { 2: 20 }, { 1: 300, 2: 100, 4: 50, 8: 20 }, { 32: 144 }];
    const verdicts = new Set(['yes', 'maybe', 'unsure', 'no', 'unknown']);
    for (const item of cargo.ships) {
        for (const mix of mixes) {
            const result = FIT.check(item, mix, options);
            assert.ok(verdicts.has(result.verdict), `${item.id}: ${result.verdict}`);
            if (typeof item.scu !== 'number') assert.equal(result.verdict, 'unknown', item.id);
            if (result.verdict === 'yes' || result.reason === 'needs-turning') {
                const sizes = item.g.flatMap((grid) => Array(grid.n || 1).fill(grid.c[0] * grid.c[1] * grid.c[2]));
                assert.equal(result.used.length, sizes.length, item.id);
                for (const [index, used] of result.used.entries()) assert.ok(used <= sizes[index], `${item.id} grid ${index}`);
                assert.equal(result.used.reduce((sum, used) => sum + used, 0), FIT.mixTotal(mix), item.id);
                assert.ok(FIT.mixTotal(mix) <= item.scu, item.id);
            }
        }
        // 1 SCU 상자로 화물칸을 꼭 채우면 (작은 상자를 받는 함선은) 언제나 들어간다.
        if (item.scu > 0 && item.scu <= 999 && item.g.every((grid) => !grid.minBox || grid.minBox === 1)) {
            assert.equal(FIT.check(item, { 1: item.scu }, options).verdict, 'yes', `${item.id} filled with 1 SCU boxes`);
            assert.equal(FIT.check(item, { 1: item.scu + 1 }, options).reason, item.scu + 1 > 999 ? 'packed' : 'over-capacity', item.id);
        }
    }
});

test('checking the whole fleet stays fast', () => {
    const started = Date.now();
    for (const mix of [{ 1: 999 }, { 1: 500, 2: 200, 4: 100 }, { 8: 40, 16: 10, 32: 5 }]) {
        for (const item of cargo.ships) FIT.check(item, mix, options);
    }
    assert.ok(Date.now() - started < 1500, `took ${Date.now() - started} ms`);
});
