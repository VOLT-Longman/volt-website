import { communityToolsRequireMembership, isCommunityResource, privateResponse } from './_shared/community-access.js';
import { requireCommunityMember, requireFleetMember } from './_shared/rbac.js';
import { isAiIndex, isFleetResource, publicHelperTools } from './_shared/fleet-access.js';
import { serveGearModel } from './_shared/gear-models.js';
import { serveStarmapTexture } from './_shared/starmap-textures.js';
import { error } from './_shared/http.js';

import { productionCommit } from './_shared/pages-release.js';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  // The production Pages hostname must not expose an alternate API/auth origin.
  // Changing only the origin preserves encoded paths and query parameters.
  if (url.hostname === 'volt-ceo.pages.dev') {
    url.protocol = 'https:';
    url.host = 'www.volt.ceo';
    const headers = new Headers({ Location: url.href });
    if (url.pathname === '/.well-known/volt-release') {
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
  if (rejected) return rejected;
  const response = await routeRequest(context, path);
  // Unknown API paths fall through to the static 404 page; API clients expect JSON.
  const lower = path.toLowerCase();
  if ((lower === '/api' || lower.startsWith('/api/')) && response.status === 404
      && !String(response.headers.get('Content-Type') || '').toLowerCase().includes('json')) {
    return error('Not found', 404);
  }
  return response;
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
