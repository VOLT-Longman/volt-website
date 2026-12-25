// The public address of the site, for the server and the check scripts.
// Static files cannot import it and repeat it instead (index.html, guide/index.html, robots.txt,
// sitemap.xml, .well-known/security.txt, js/main.js, js/theme-init.js); tests/functions/site-address.test.mjs
// keeps them in step.
export const SITE_HOST = 'www.volt-fleet.com';
export const SITE_ORIGIN = `https://${SITE_HOST}`;

// The Pages project keeps its original name. Only this host may announce the production commit.
export const PAGES_HOST = 'volt-ceo.pages.dev';

// Names that reach the project but never show the site themselves: the project's own alias, the name
// without www, the spare name volt.it.kr, and the address used until 25 December 2026.
export const MOVED_HOSTS = new Set([
  PAGES_HOST, 'volt-fleet.com', 'www.volt.it.kr', 'volt.it.kr', 'www.volt.ceo', 'volt.ceo'
]);
