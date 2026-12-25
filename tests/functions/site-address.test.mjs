import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SITE_ORIGIN } from '../../functions/_shared/site-address.js';
import { discordRedirectUri } from '../../functions/_shared/discord-auth.js';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('static files name the same address as the server', () => {
  for (const file of ['index.html', 'guide/index.html', 'robots.txt', 'sitemap.xml', '.well-known/security.txt', 'js/main.js']) {
    const named = new Set(read(file).match(/https?:\/\/[\w.-]*volt(?:\.ceo|\.it\.kr|-fleet\.com)/g));
    assert.deepEqual([...named], [SITE_ORIGIN], file);
  }
});

test('a page opened over http moves to the same page over https, only on the site itself', () => {
  const visit = (href) => {
    const { protocol, hostname, hash } = new URL(href);
    let moved = null;
    vm.runInNewContext(read('js/theme-init.js'), {
      window: { location: { href, protocol, hostname, hash, replace: (target) => { moved = target; } }, addEventListener() {} },
      document: { documentElement: { setAttribute() {} } },
      localStorage: { removeItem() {} },
      MutationObserver: class { observe() {} }
    });
    return moved;
  };
  assert.equal(visit(`http://${new URL(SITE_ORIGIN).host}/?notice=a#ships?q=b`), `${SITE_ORIGIN}/?notice=a#ships?q=b`);
  for (const href of [`${SITE_ORIGIN}/`, 'http://localhost:8787/', 'http://a1b2c3d4.volt-ceo.pages.dev/']) assert.equal(visit(href), null);
});

test('Discord sends visitors back to the current address even while the setting names one the site has left', () => {
  const back = (address) => discordRedirectUri({ DISCORD_REDIRECT_URI: `${address}/auth/discord/callback` });
  for (const address of [SITE_ORIGIN, 'https://www.volt.ceo', 'https://volt.ceo', 'https://www.volt.it.kr', 'https://volt-ceo.pages.dev']) {
    assert.equal(back(address), `${SITE_ORIGIN}/auth/discord/callback`);
  }
  assert.equal(back('http://localhost:8788'), 'http://localhost:8788/auth/discord/callback');
  assert.throws(() => discordRedirectUri({}), /DISCORD_REDIRECT_URI/);
});
