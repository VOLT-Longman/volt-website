const { test, expect } = require('@playwright/test');
const { mockApi, gotoSection } = require('./helpers');

const invite='https://discord.gg/volt-starcitizen';
test('public homepage and mobile community actions use the updated Discord invite', async ({page})=>{
    await mockApi(page,{loggedIn:false});
    await gotoSection(page,'#home');
    const urls=await page.locator('a[href^="https://discord.gg/"]').evaluateAll(anchors=>anchors.map(a=>a.getAttribute('href')));
    expect(urls.length).toBeGreaterThan(5);
    expect(urls.every(url=>url===invite)).toBe(true);
    await expect(page.locator('[data-i18n="hero.btnDiscord"]').first()).toHaveAttribute('href',invite);
    await page.setViewportSize({width:390,height:844});
    await expect(page.locator('.mobile-discord-link')).toHaveAttribute('href',invite);
    await gotoSection(page,'#privacy');
    await expect(page.locator('#privacy a[href^="https://discord.gg/"]')).toHaveAttribute('href',invite);
    // Do not follow the external invitation. These tests verify the site's rendered destination.
});
