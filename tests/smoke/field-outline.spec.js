const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

// 입력칸은 테두리가 유일한 단서다: 바깥 면과 3:1 이상(WCAG 1.4.11, docs/design-system.md 의 --line-field).
const screens = ['ships', 'routes', 'trade-planner', 'missions', 'mining', 'gear', 'loadout', 'market', 'notices'];

for (const screen of screens) {
    test(`입력칸 테두리가 바깥 면과 3:1 이상이다: ${screen}`, async ({ page }) => {
        await mockApi(page, { fleet: true });
        await gotoSection(page, `#${screen}`);
        const measure = () => page.evaluate(() => {
            const parse = (value) => { const n = value.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; };
            const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3]));
            const lum = (rgb) => {
                const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
                return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const face = (node) => {
                const layers = [];
                for (let el = node; el; el = el.parentElement) {
                    const color = parse(getComputedStyle(el).backgroundColor);
                    if (color[3] > 0) layers.unshift(color);
                    if (color[3] === 1) break;
                }
                return layers.reduce((base, layer) => over(layer, base), [0, 0, 0]);
            };
            const fields = [...document.querySelectorAll('#main-content :is(input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="hidden"]), select, textarea):not(:disabled)')]
                .filter((el) => el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && el.getBoundingClientRect().width > 20);
            return fields.map((field) => {
                // 공지 검색처럼 틀이 테두리를 갖는 칸은 그 틀을 잰다.
                const box = parseFloat(getComputedStyle(field).borderTopWidth) > 0 ? field : field.parentElement;
                const style = getComputedStyle(box);
                const edge = lum(over(parse(style.borderTopColor), face(box)));
                const outside = lum(face(box.parentElement));
                const ratio = parseFloat(style.borderTopWidth) > 0 ? (Math.max(edge, outside) + 0.05) / (Math.min(edge, outside) + 0.05) : 1;
                return { field: field.id || field.className, ratio: Number(ratio.toFixed(2)) };
            });
        });
        await expect.poll(async () => (await measure()).length, { timeout: 15000 }).toBeGreaterThan(0);
        await expect.poll(async () => (await measure()).filter((item) => item.ratio < 3)).toEqual([]);
    });
}
