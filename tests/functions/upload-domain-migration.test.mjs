import test from 'node:test';
import assert from 'node:assert/strict';
import { currentPictureUrl, ownedUploadKeyFromUrl, uploadPublicUrl } from '../../functions/_shared/upload-cleanup.js';
import { galleryInput, leaderInput, mapGallery, mapLeader, mapPartnerFleet, partnerFleetInput } from '../../functions/_shared/cms.js';
import { onRequest as servePicture } from '../../functions/gallery/[file].js';

const key = 'gallery/1780000000000-12345678-1234-1234-1234-123456789abc.webp';
const env = {
  R2_PUBLIC_BASE_URL: 'https://images.volt.it.kr',
  R2_PUBLIC_LEGACY_BASE_URLS: '["https://images.volt.ceo","https://old-bucket.r2.dev/"]'
};

test('image domain migration preserves ownership of current and old uploads', () => {
  assert.equal(ownedUploadKeyFromUrl('https://images.volt.it.kr/' + key, env), key);
  assert.equal(ownedUploadKeyFromUrl(`https://images.volt.ceo/${key}`, env), key);
  assert.equal(ownedUploadKeyFromUrl(`https://old-bucket.r2.dev/${key}`, env), key);
  for (const url of [
    `https://old-bucket.r2.dev.evil.example/${key}`,
    `https://unrelated.r2.dev/${key}`,
    `https://old-bucket.r2.dev/${key}?download=1`,
    'https://old-bucket.r2.dev/gallery/manual.webp'
  ]) assert.equal(ownedUploadKeyFromUrl(url, env), null);
});

test('malformed or unsafe aliases do not authorize external upload URLs', () => {
  for (const aliases of ['broken JSON', '{}', '[null,4]', '["http://old-bucket.r2.dev"]', '["https://user@old-bucket.r2.dev"]', '["https://old-bucket.r2.dev?x=1"]']) {
    assert.equal(ownedUploadKeyFromUrl(`https://old-bucket.r2.dev/${key}`, { ...env, R2_PUBLIC_LEGACY_BASE_URLS: aliases }), null);
    assert.equal(ownedUploadKeyFromUrl(`https://images.volt.it.kr/${key}`, { ...env, R2_PUBLIC_LEGACY_BASE_URLS: aliases }), key);
  }
  assert.equal(ownedUploadKeyFromUrl(`/${key}`, {}), key);
});

const retired = `https://images.volt.ceo/${key}`;
const current = `https://www.volt-fleet.com/${key}`;

test('uploads saved under the retired picture address are shown under the site itself', () => {
  assert.equal(currentPictureUrl(retired), current);
  assert.equal(currentPictureUrl(current), current);
  for (const other of ['https://images.volt.ceo/gallery/manual.webp', `http://images.volt.ceo/${key}`, `${retired}?download=1`,
    `https://images.volt.ceo.evil.example/${key}`, `https://old-bucket.r2.dev/${key}`, 'https://cdn.discordapp.com/avatars/1/2.png', `/${key}`, '', null, undefined]) {
    assert.equal(currentPictureUrl(other), other);
  }
  const gallery = mapGallery({ id: 'g', title: 'photo', image_url: retired });
  assert.deepEqual([gallery.src, gallery.thumb], [current, current]);
  const leader = mapLeader({ id: 'l', name: 'A', avatar_url: retired });
  assert.deepEqual([leader.avatarUrl, leader.photoUrl, leader.imageUrl], [current, current, current]);
  const partner = mapPartnerFleet({ id: 'p', name: 'A', logo_url: retired });
  assert.deepEqual([partner.photoUrl, partner.imageUrl, partner.logoUrl], [current, current, current]);
});

test('new uploads and edited items are stored under the site itself', () => {
  assert.deepEqual([uploadPublicUrl(key, {}), uploadPublicUrl(key, { R2_PUBLIC_BASE_URL: 'https://images.volt.ceo/' })], [current, current]);
  // A separate picture address that is still in use keeps its say.
  assert.equal(uploadPublicUrl(key, { R2_PUBLIC_BASE_URL: 'https://pictures.example' }), `https://pictures.example/${key}`);
  const gallery = galleryInput({ title: 'photo', imageUrl: retired, thumbUrl: retired });
  assert.deepEqual([gallery.image_url, gallery.thumb_url], [current, current]);
  assert.equal(leaderInput({ name: 'A', avatarUrl: retired }).avatar_url, current);
  const partner = partnerFleetInput({ name: 'A', photoUrl: retired, logoUrl: retired });
  assert.deepEqual([partner.photo_url, partner.logo_url], [current, current]);
});

test('the picture address serves uploads from the gallery bucket and nothing else', async () => {
  const asked = [];
  const stored = (name) => { asked.push(name); return name === key ? { size: 3, body: 'abc' } : null; };
  const bucket = { get: async (name) => stored(name), head: async (name) => stored(name) };
  const open = (name, method = 'GET', settings = { GALLERY_BUCKET: bucket }) => servePicture({
    request: new Request(`https://www.volt-fleet.com/gallery/${name}`, { method }), env: settings, params: { file: name }
  });
  const file = key.slice('gallery/'.length);

  const picture = await open(file);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers.get('Content-Type'), 'image/webp');
  assert.equal(picture.headers.get('Content-Length'), '3');
  assert.equal(picture.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.equal(picture.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(await picture.text(), 'abc');
  const head = await open(file, 'HEAD');
  assert.deepEqual([head.status, head.headers.get('Content-Length'), await head.text()], [200, '3', '']);

  const absent = await open(file.replace('178', '179'));
  assert.deepEqual([absent.status, absent.headers.get('Cache-Control')], [404, 'no-store']);
  asked.length = 0;
  for (const name of ['manual.webp', `${file}.html`, `../${file}`, `x/${file}`]) assert.equal((await open(name)).status, 404);
  assert.equal((await open(file, 'POST')).status, 405);
  assert.equal((await open(file, 'GET', {})).status, 503);
  assert.deepEqual(asked, []);
});
