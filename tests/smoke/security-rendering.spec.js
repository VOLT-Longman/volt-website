const { test, expect } = require('@playwright/test');
const { mockApi } = require('./helpers');

test('search rendering sanitizes active markup and preserves the focused native field', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await page.waitForSelector('#loading-splash', { state: 'hidden' });
    const result = await page.evaluate(() => {
        const host = document.createElement('div');
        document.body.append(host);
        const render = window.VOLT_SEARCH_RENDER;
        render(host, '<div><input type="search" id="security-fixture-field" value="abc"><span data-probe="ok">안전</span></div>');
        const field = host.querySelector('input');
        field.focus();
        field.setSelectionRange(1, 1);
        render(host, '<div><input type="search" id="security-fixture-field" value="abc"><span data-probe="ok">안전</span><a href="javascript:void(0)">제거</a><img src="/assets/images/VOLT_logo.webp" onerror="void(0)"><script>void(0)</script><iframe srcdoc="test"></iframe></div>');
        const answer = {
            sameField: document.activeElement === field,
            caret: field.selectionStart,
            text: host.querySelector('[data-probe]')?.textContent,
            active: host.querySelector('script,iframe,[onerror],[srcdoc]') !== null,
            unsafeHref: host.querySelector('a')?.hasAttribute('href') ?? false
        };
        host.remove();
        return answer;
    });
    expect(result).toEqual({ sameField: true, caret: 1, text: '안전', active: false, unsafeHref: false });
});

test('static translation HTML keys permit only known styles and never parse unknown keys', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await page.waitForSelector('#loading-splash', { state: 'hidden' });
    const result = await page.evaluate(() => {
        const host = document.createElement('div');
        const known = document.createElement('h2');
        known.setAttribute('data-i18n-html', 'ai.title');
        const unknown = document.createElement('p');
        unknown.setAttribute('data-i18n-html', '<b>unknown-key</b>');
        unknown.textContent = 'unchanged';
        host.append(known, unknown);
        window.VOLT_I18N.applyStatic(host);
        return { accent: known.querySelector('.accent')?.textContent, badge: !!known.querySelector('.volt-ai-status-badge'), unknown: unknown.textContent, parsed: !!unknown.querySelector('b') };
    });
    expect(result).toEqual({ accent: 'AI', badge: true, unknown: 'unchanged', parsed: false });
});
