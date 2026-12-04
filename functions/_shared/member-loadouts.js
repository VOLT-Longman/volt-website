// wave2a:account-save
// 멤버 계정에 저장하는 로드아웃(/api/me/loadouts). 로그인·멤버 확인은 requireCommunityMember(함대 Discord 커뮤니티 멤버 역할)를 쓴다.
// 테이블(member_loadouts)은 migrations/0020_member_loadouts.sql이 만든다. 운영 D1에 아직 적용하지 않은 상태로
// 이 코드가 먼저 배포될 수 있으므로, 테이블이 없으면 "아직 사용할 수 없음"으로 답하고 화면은 브라우저 저장만 쓴다.
import { requireCommunityMember } from './rbac.js';
import { createId, error, isJsonRequest, json, nowIso, requireDb } from './http.js';
import { enforceRateLimit } from './rate-limit.js';

export const MEMBER_LOADOUT_LIMIT = 50;
export const MAX_PAYLOAD_LENGTH = 16384;
export const MAX_NAME_LENGTH = 40;
export const MAX_IMPORT_ITEMS = 10;
const MAX_BODY_LENGTH = 20000;
const MAX_IMPORT_BODY_LENGTH = 200000;
const MAX_PATH_LENGTH = 240;
const MAX_ITEM_ID_LENGTH = 160;
const MAX_MAP_ENTRIES = 400;
const WRITE_RATE_LIMIT = { limit: 30, windowSeconds: 60 };
const IMPORT_RATE_LIMIT = { limit: 10, windowSeconds: 600 };
const SHIP_ID = /^[a-z0-9_]{1,80}$/iu;
const LOADOUT_ID = /^loadout-[0-9a-f-]{36}$/u;
const UNAVAILABLE_CODE = 'account_loadouts_unavailable';
// 제어 문자(줄바꿈 포함)는 이름·경로에 허용하지 않는다.
export const hasControl = (text) => [...text].some((character) => { const code = character.charCodeAt(0); return code < 32 || code === 127; }); // wave2b:builds — export(빌드 모음이 같은 검사를 쓴다)

export function isMissingTable(caught) {
  return /no such table:?\s*member_loadouts/iu.test(String(caught?.message || caught || ''));
}

function unavailable() {
  return json({ error: '계정 저장 기능을 아직 사용할 수 없습니다. 이 브라우저에 저장한 로드아웃은 그대로 쓸 수 있습니다.', code: UNAVAILABLE_CODE, available: false }, { status: 503 });
}

export class InputError extends Error { // wave2b:builds — export
  constructor(message, status = 422) { super(message); this.status = status; }
}

// 본문 크기를 먼저 확인한 뒤에만 JSON으로 읽는다(큰 요청을 해석하느라 CPU를 쓰지 않게).
export async function readLimitedJson(request, maxLength) { // wave2b:builds — export
  if (!isJsonRequest(request)) throw new InputError('Content-Type must be application/json', 415);
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxLength) throw new InputError('Request body is too large', 413);
  const textBody = await request.text();
  if (textBody.length > maxLength) throw new InputError('Request body is too large', 413);
  try {
    const body = JSON.parse(textBody);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return body;
  } catch (_error) { throw new InputError('Invalid JSON body', 400); }
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function cleanMap(value, label, keep) {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) throw new InputError(`${label} must be an object`);
  const entries = Object.entries(value);
  if (entries.length > MAX_MAP_ENTRIES) throw new InputError(`${label} has too many entries`);
  const out = {};
  for (const [key, raw] of entries) {
    if (!key || key.length > MAX_PATH_LENGTH || hasControl(key)) throw new InputError(`${label} has an invalid key`);
    const kept = keep(raw);
    if (kept !== undefined) out[key] = kept;
  }
  return out;
}

export function cleanName(value) {
  const name = String(value ?? '').trim();
  if (!name) throw new InputError('name is required');
  if (name.length > MAX_NAME_LENGTH) throw new InputError(`name is too long (max ${MAX_NAME_LENGTH} characters)`);
  if (hasControl(name)) throw new InputError('name has invalid characters');
  return name;
}

export function cleanShip(value) {
  const ship = String(value ?? '').trim();
  if (!SHIP_ID.test(ship)) throw new InputError('ship is invalid');
  return ship.toLowerCase();
}

// 서버는 모양과 크기만 확인한다. 부품이 그 자리에 맞는지는 불러올 때 화면이 게임 자료로 다시 거른다.
export function cleanPayload(body) {
  const overrides = cleanMap(body.overrides, 'overrides', (raw) => {
    if (typeof raw !== 'string' || raw.length > MAX_ITEM_ID_LENGTH || hasControl(raw)) throw new InputError('overrides has an invalid value');
    return raw;
  });
  const off = cleanMap(body.off, 'off', (raw) => (raw === true ? true : undefined));
  const operationInput = body.operation === undefined || body.operation === null ? {} : body.operation;
  if (!isPlainObject(operationInput)) throw new InputError('operation must be an object');
  const power = cleanMap(operationInput.power, 'operation.power', (raw) => {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 1000) throw new InputError('operation.power has an invalid value');
    return value;
  });
  const activeModules = cleanMap(operationInput.activeModules, 'operation.activeModules', (raw) => (raw === true ? true : undefined));
  const payload = { overrides, off, operation: { power, activeModules } };
  const payloadJson = JSON.stringify(payload);
  if (payloadJson.length > MAX_PAYLOAD_LENGTH) throw new InputError(`Loadout is too large (max ${MAX_PAYLOAD_LENGTH} characters)`, 413);
  return { payload, payloadJson };
}

function inputFailure(caught) {
  if (caught instanceof InputError) return error(caught.message, caught.status);
  throw caught;
}

// 목록 응답: 저장할 때 이미 검사·직렬화한 payload_json을 다시 해석하지 않고 그대로 이어 붙인다(CPU 절약).
function itemJson(row) {
  const payload = typeof row.payload_json === 'string' && row.payload_json.startsWith('{') ? row.payload_json : '{}';
  return `{"id":${JSON.stringify(row.id)},"name":${JSON.stringify(row.name)},"ship":${JSON.stringify(row.ship_id)},"createdAt":${JSON.stringify(row.created_at || '')},"updatedAt":${JSON.stringify(row.updated_at || '')},"payload":${payload}}`;
}

function listResponse(account, rows, extra = '') {
  return new Response(`{"available":true,"account":${JSON.stringify(account)},"limit":${MEMBER_LOADOUT_LIMIT}${extra},"items":[${rows.map(itemJson).join(',')}]}`, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

async function listRows(db, sub) {
  const result = await db.prepare('SELECT id, name, ship_id, payload_json, created_at, updated_at FROM member_loadouts WHERE user_sub = ? ORDER BY updated_at DESC, id LIMIT ?')
    .bind(sub, MEMBER_LOADOUT_LIMIT).all();
  return result.results || [];
}

export async function listLoadouts(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  try {
    return listResponse(session.sub, await listRows(requireDb(env), session.sub));
  } catch (caught) {
    // 조회는 화면이 처음 묻는 요청이다. 오류 상태로 답하면 브라우저 콘솔에 실패가 남으므로 200 + available:false로 알린다.
    if (isMissingTable(caught)) return json({ available: false, code: UNAVAILABLE_CODE, account: session.sub, items: [] });
    throw caught;
  }
}

// 같은 함선·같은 이름이면 덮어쓴다(브라우저 저장과 같은 규칙). 새 항목은 상한(50개) 안에서만 만든다.
const UPSERT_SQL = `INSERT INTO member_loadouts (id, user_sub, name, ship_id, payload_json, created_at, updated_at)
  SELECT ?, ?, ?, ?, ?, ?, ?
  WHERE (SELECT count(*) FROM member_loadouts WHERE user_sub = ?) < ?
     OR EXISTS (SELECT 1 FROM member_loadouts WHERE user_sub = ? AND ship_id = ? AND name = ?)
  ON CONFLICT(user_sub, ship_id, name) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at
  RETURNING id, created_at, updated_at`;

export async function saveLoadout(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `member-loadouts:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let name; let ship; let payloadJson; let payload;
  try {
    const body = await readLimitedJson(request, MAX_BODY_LENGTH);
    name = cleanName(body.name);
    ship = cleanShip(body.ship);
    ({ payload, payloadJson } = cleanPayload(body));
  } catch (caught) { return inputFailure(caught); }
  const timestamp = nowIso();
  const newId = createId('loadout');
  let row;
  try {
    row = await requireDb(env).prepare(UPSERT_SQL)
      .bind(newId, session.sub, name, ship, payloadJson, timestamp, timestamp, session.sub, MEMBER_LOADOUT_LIMIT, session.sub, ship, name).first();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!row) return json({ error: `계정에는 로드아웃을 ${MEMBER_LOADOUT_LIMIT}개까지 저장할 수 있습니다.`, code: 'limit', limit: MEMBER_LOADOUT_LIMIT }, { status: 409 });
  return json({ created: row.id === newId, item: { id: row.id, name, ship, createdAt: row.created_at, updatedAt: row.updated_at, payload } });
}

export async function updateLoadout(request, env, id) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!LOADOUT_ID.test(String(id || ''))) return error('Not found', 404);
  const limited = await enforceRateLimit(env, `member-loadouts:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let name = null; let payloadJson = null;
  try {
    const body = await readLimitedJson(request, MAX_BODY_LENGTH);
    if (body.name !== undefined) name = cleanName(body.name);
    if (body.overrides !== undefined || body.off !== undefined || body.operation !== undefined) payloadJson = cleanPayload(body).payloadJson;
    if (name === null && payloadJson === null) throw new InputError('Nothing to update');
  } catch (caught) { return inputFailure(caught); }
  const timestamp = nowIso();
  let row;
  try {
    // 소유자 조건(user_sub)을 같은 문장에 넣는다. 다른 멤버의 항목은 없는 것과 똑같이 404로 답한다.
    row = await requireDb(env).prepare(`UPDATE member_loadouts SET name = COALESCE(?, name), payload_json = COALESCE(?, payload_json), updated_at = ?
      WHERE id = ? AND user_sub = ? RETURNING id, name, ship_id, payload_json, created_at, updated_at`)
      .bind(name, payloadJson, timestamp, id, session.sub).first();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    if (/UNIQUE constraint failed/iu.test(String(caught?.message || ''))) return json({ error: '같은 함선에 같은 이름의 로드아웃이 이미 있습니다.', code: 'name_taken' }, { status: 409 });
    throw caught;
  }
  if (!row) return error('Not found', 404);
  return new Response(`{"item":${itemJson(row)}}`, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export async function deleteLoadout(request, env, id) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  if (!LOADOUT_ID.test(String(id || ''))) return error('Not found', 404);
  const limited = await enforceRateLimit(env, `member-loadouts:${session.sub}`, WRITE_RATE_LIMIT);
  if (limited) return limited;
  let result;
  try {
    result = await requireDb(env).prepare('DELETE FROM member_loadouts WHERE id = ? AND user_sub = ?').bind(id, session.sub).run();
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  if (!Number(result?.meta?.changes)) return error('Not found', 404);
  return json({ deleted: id });
}

// 브라우저에 저장된 로드아웃을 계정으로 옮겨 적는다. 브라우저 사본은 화면이 지우지 않는다.
// 계정에 같은 함선·같은 이름이 이미 있으면 계정 쪽을 덮어쓰지 않고 건너뛴다.
export async function importLoadouts(request, env) {
  const session = await requireCommunityMember(request, env);
  if (session instanceof Response) return session;
  const limited = await enforceRateLimit(env, `member-loadouts-import:${session.sub}`, IMPORT_RATE_LIMIT);
  if (limited) return limited;
  let body;
  try {
    body = await readLimitedJson(request, MAX_IMPORT_BODY_LENGTH);
    if (!Array.isArray(body.items)) throw new InputError('items must be an array');
    if (body.items.length > MAX_IMPORT_ITEMS) throw new InputError(`Send at most ${MAX_IMPORT_ITEMS} loadouts per request`, 413);
  } catch (caught) { return inputFailure(caught); }
  const valid = []; let invalid = 0;
  const seen = new Set();
  for (const raw of body.items) {
    try {
      if (!isPlainObject(raw)) throw new InputError('item must be an object');
      const name = cleanName(raw.name);
      const ship = cleanShip(raw.ship);
      const key = `${ship}\u0000${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      valid.push({ name, ship, key, payloadJson: cleanPayload(raw).payloadJson });
    } catch (caught) {
      if (!(caught instanceof InputError)) throw caught;
      invalid += 1;
    }
  }
  const db = requireDb(env);
  let existing;
  try {
    existing = new Set((await listRows(db, session.sub)).map((row) => `${row.ship_id}\u0000${row.name}`));
  } catch (caught) {
    if (isMissingTable(caught)) return unavailable();
    throw caught;
  }
  const fresh = valid.filter((item) => !existing.has(item.key));
  const duplicates = valid.length - fresh.length;
  let imported = 0;
  if (fresh.length) {
    const timestamp = nowIso();
    // 한 번의 batch(트랜잭션) 안에서 문장마다 개수를 다시 세므로 동시에 보내도 상한을 넘지 않는다.
    const statements = fresh.map((item) => db.prepare(`INSERT INTO member_loadouts (id, user_sub, name, ship_id, payload_json, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM member_loadouts WHERE user_sub = ?) < ?
      ON CONFLICT(user_sub, ship_id, name) DO NOTHING`)
      .bind(createId('loadout'), session.sub, item.name, item.ship, item.payloadJson, timestamp, timestamp, session.sub, MEMBER_LOADOUT_LIMIT));
    let results;
    try { results = await db.batch(statements); }
    catch (caught) {
      if (isMissingTable(caught)) return unavailable();
      throw caught;
    }
    imported = results.reduce((sum, result) => sum + (Number(result?.meta?.changes) > 0 ? 1 : 0), 0);
  }
  const overLimit = fresh.length - imported;
  return listResponse(session.sub, await listRows(db, session.sub), `,"imported":${imported},"duplicates":${duplicates},"invalid":${invalid},"overLimit":${overLimit}`);
}
