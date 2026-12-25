import { communityToolsRequireMembership, isCommunityResource, privateResponse } from './_shared/community-access.js';
import { requireCommunityMember, requireFleetMember } from './_shared/rbac.js';
import { isAiIndex, isFleetResource, publicHelperTools } from './_shared/fleet-access.js';
import { serveGearModel } from './_shared/gear-models.js';
import { serveStarmapTexture } from './_shared/starmap-textures.js';
import { error } from './_shared/http.js';
import { MOVED_HOSTS, PAGES_HOST, SITE_HOST } from './_shared/site-address.js';

import { productionCommit } from './_shared/pages-release.js';

// Last line of defence: without it an unexpected throw becomes the platform's bare
// error page and leaves no trace. A response that has already started streaming
// cannot be caught here.
export async function onRequest(context) {
  try {
    return await handleRequest(context);
  } catch (failure) {
    return unexpectedFailure(context.request, failure);
  }
}

function isApiPath(lowerPath) {
  return lowerPath === '/api' || lowerPath.startsWith('/api/') || lowerPath === '/auth' || lowerPath.startsWith('/auth/');
}

// One structured line for Cloudflare logs. Only the method, the path (no query string:
// it can carry OAuth codes) and the error itself; never cookies, headers, bodies or addresses.
export function failureLogEntry(request, failure) {
  let route = '';
  try { route = new URL(request.url).pathname.slice(0, 200); } catch (_error) { /* Unparseable URL: leave the route empty. */ }
  const known = failure instanceof Error;
  return {
    event: 'unhandled_exception',
    method: String(request.method || '').slice(0, 10),
    route,
    name: String(known ? failure.name : typeof failure).slice(0, 80),
    message: String(known ? failure.message : failure).slice(0, 300),
    stack: known && typeof failure.stack === 'string' ? failure.stack.split('\n').slice(0, 8).join('\n').slice(0, 1200) : ''
  };
}

function unexpectedFailure(request, failure) {
  const entry = failureLogEntry(request, failure);
  try { console.error(JSON.stringify(entry)); } catch (_error) { /* Logging must never mask the 500 below. */ }
  // API clients get the site's JSON error shape. A failed page or asset request is
  // answered with a short uncacheable notice: serving the file anyway could skip an
  // access check that did not finish.
  if (isApiPath(entry.route.toLowerCase())) return apiResponseDefaults(error('Internal server error', 500));
  return new Response('일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.\nSomething went wrong. Please try again shortly.\n', {
    status: 500,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

// _headers covers static files only, so Functions responses get these defaults here.
// Nothing an endpoint set on purpose is replaced, and a response that already has
// every header is returned as the same object.
function apiResponseDefaults(response) {
  const missing = [];
  if (!response.headers.has('X-Content-Type-Options')) missing.push(['X-Content-Type-Options', 'nosniff']);
  // Redirects keep the browser default so the Discord sign-in round trip is unchanged.
  if (!response.headers.has('Referrer-Policy') && (response.status < 300 || response.status > 399)) missing.push(['Referrer-Policy', 'no-referrer']);
  if (!response.headers.has('Cache-Control') && String(response.headers.get('Content-Type') || '').toLowerCase().includes('json')) {
    missing.push(['Cache-Control', 'no-store']);
  }
  if (!missing.length || response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of missing) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handleRequest(context) {
  const url = new URL(context.request.url);
  // The Pages alias, old domains and new apex must not expose alternate API/auth origins.
  // Changing only the origin preserves encoded paths and query parameters.
  if (MOVED_HOSTS.has(url.hostname)) {
    const announcesRelease = url.hostname === PAGES_HOST && url.pathname === '/.well-known/volt-release';
    url.protocol = 'https:';
    url.hostname = SITE_HOST;
    url.port = '';
    // Browsers keep a permanent redirect without any limit unless the answer names one.
    const headers = new Headers({ Location: url.href, 'Cache-Control': 'public, max-age=3600' });
    if (announcesRelease) {
      headers.set('Cache-Control', 'no-store');
      if (productionCommit) headers.set('X-VOLT-Production-Commit', productionCommit);
    }
    return new Response(null, { status: 308, headers });
  }
  const response = await serveRequest(context);
  if (/^[a-z0-9-]+\.volt-ceo\.pages\.dev$/.test(url.hostname)) {
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  return response;
}

// The Pages build output is the repository root, so development-only files would
// otherwise be downloadable. The site itself never requests any of these paths.
const REPOSITORY_ONLY_DIRECTORIES = ['/docs', '/tests', '/scripts', '/migrations', '/functions', '/.github', '/.git', '/tools', '/node_modules', '/data/external'];
const REPOSITORY_ONLY_FILES = new Set(['/package.json', '/package-lock.json', '/biome.json', '/playwright.config.js', '/.gitignore', '/.gitattributes', '/.nvmrc', '/.dev.vars']);

export function isRepositoryOnlyPath(rawPath) {
  const path = String(rawPath).toLowerCase();
  return REPOSITORY_ONLY_FILES.has(path) || /^\/[^/]+\.md$/.test(path)
    || REPOSITORY_ONLY_DIRECTORIES.some((directory) => path === directory || path.startsWith(directory + '/'));
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// SameSite=Lax cookies are the only other CSRF barrier. Browsers send Origin on every
// state-changing request and Sec-Fetch-Site on all modern requests; requests without
// them (server-side tools, old clients) keep working as before.
function crossSiteRejection(request, path) {
  const lower = path.toLowerCase();
  if (!lower.startsWith('/api/') && !lower.startsWith('/auth/')) return null;
  const site = String(request.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
    const origin = request.headers.get('Origin');
    if (site === 'cross-site' || (origin !== null && origin !== new URL(request.url).origin)) {
      return privateResponse(error('Cross-site request rejected', 403));
    }
    return null;
  }
  // Logging out via a link on another site would sign the visitor out without consent.
  if (lower === '/auth/logout' && site === 'cross-site') {
    return new Response(null, { status: 302, headers: { Location: '/', 'Cache-Control': 'no-store' } });
  }
  return null;
}

async function serveRequest(context) {
  let path;
  try {
    const decoded = decodeURIComponent(new URL(context.request.url).pathname);
    // Do not let a later decoder interpret nested escapes differently from the
    // access check. Query strings are not part of this path validation.
    const controlCharacter = [...decoded].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
    if (/%[0-9a-f]{2}/i.test(decoded) || /[?#]/.test(decoded) || controlCharacter) throw new Error('Ambiguous path');
    const segments = [];
    for (const segment of decoded.replace(/\\/g, '/').split('/')) {
      if (!segment || segment === '.') continue;
      if (segment === '..') segments.pop();
      else segments.push(segment);
    }
    path = '/' + segments.join('/');
    if (/^\/(?:data|assets\/models)\/starmap;/i.test(path)) throw new Error('Ambiguous map path');
  }
  catch (_error) { return privateResponse(new Response('Invalid path', { status: 400 })); }
  if (isRepositoryOnlyPath(path)) {
    return privateResponse(new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
  }
  const rejected = crossSiteRejection(context.request, path);
  const lower = path.toLowerCase();
  if (rejected) return isApiPath(lower) ? apiResponseDefaults(rejected) : rejected;
  const response = await routeRequest(context, path);
  // Unknown API paths fall through to the static 404 page; API clients expect JSON.
  if ((lower === '/api' || lower.startsWith('/api/')) && response.status === 404
      && !String(response.headers.get('Content-Type') || '').toLowerCase().includes('json')) {
    return apiResponseDefaults(error('Not found', 404));
  }
  return isApiPath(lower) ? apiResponseDefaults(response) : response;
}

async function routeRequest(context, path) {
  if (isFleetResource(path)) {
    if (isAiIndex(path) || !publicHelperTools(context.env)) {
      const member = await requireFleetMember(context.request, context.env);
      if (member instanceof Response) return privateResponse(member);
    }
    const lower = path.toLowerCase();
    if (lower.startsWith('/assets/models/gear')) return serveGearModel(context, path);
    if (lower.startsWith('/assets/models/starmap')) return serveStarmapTexture(context, path);
    return privateResponse(await context.next());
  }
  if (!isCommunityResource(path)) return context.next();
  if (communityToolsRequireMembership(context.env)) {
    const member = await requireCommunityMember(context.request, context.env);
    // Authorization runs before either an upstream cache hit or a static asset.
    if (member instanceof Response) return privateResponse(member);
  }
  // Keep temporary public responses out of browser/CDN caches so restoring the
  // gate does not leave newly cached public copies behind.
  return privateResponse(await context.next());
}
