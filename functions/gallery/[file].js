import { isOwnedUploadKey } from '../_shared/upload-cleanup.js';

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Pictures uploaded in the admin screen, read from the gallery bucket under the site's own address
// (currentPictureUrl). They are as public as the pages that show them. A file name holds a random id and
// is never reused for another picture, so a browser may keep the file for a year.
export async function onRequest({ request, env, params }) {
  const head = request.method === 'HEAD';
  const refuse = (status, text) => new Response(head ? null : text, {
    status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
  if (!head && request.method !== 'GET') return refuse(405, 'Method not allowed');
  const key = `gallery/${params.file}`;
  if (!isOwnedUploadKey(key)) return refuse(404, 'Not found');
  if (!env.GALLERY_BUCKET) return refuse(503, 'Pictures are not available');
  const object = await env.GALLERY_BUCKET[head ? 'head' : 'get'](key);
  if (!object) return refuse(404, 'Not found');
  const headers = new Headers({
    'Content-Type': TYPES[key.split('.').pop().toLowerCase()],
    'Content-Length': String(object.size),
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff'
  });
  return new Response(head ? null : object.body, { headers });
}
