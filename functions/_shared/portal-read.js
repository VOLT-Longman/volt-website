// Only for opt-in portal SSO reads. Plain D1 binding, no in-memory authorization cache.
import { requireDb } from './http.js';
import { recordMembership } from './member-lapses.js';

export const prepared = env => env.VOLT_CONNECTED_PREVIEW === undefined && env.VOLT_AUTH_PILOT === undefined && env.VOLT_PORTAL_READS === 'v1';
const base = ' FROM portal_read_schema v JOIN schema_migrations m ON m.id=\'0027\' ';
export async function provisionedDb(env) {
  const db=requireDb(env);
  if (!await db.prepare('SELECT v.version'+base+'WHERE v.version=1').first()) throw Error('portal schema');
  return db;
}

const ttl=5000;
// Conditional projection: valid cache hits return no credential. Due checks do not read old roles.
const fields=`s.id,s.user_sub,s.expires_at,s.checked_at,
 CASE WHEN s.checked_at>?1 THEN s.role_ids END AS role_ids,
 CASE WHEN s.checked_at<=?1 AND s.expires_at>?2 THEN s.token END AS token`;
export const linkRead='SELECT l.expires_at AS link_expiry,'+fields+base+`
 LEFT JOIN portal_sso_links l ON l.token_hash=?3 AND l.expires_at>?2
 LEFT JOIN security_sessions s ON s.id=l.session_id AND s.user_sub=l.user_sub
 WHERE v.version=1`;
const directRead='SELECT '+fields+base+`
 LEFT JOIN security_sessions s ON s.id=?3 AND s.user_sub=?4
 WHERE v.version=1`;
const active=' WHERE id=? AND user_sub=? AND checked_at=? AND expires_at>?';
const linked=` AND EXISTS (SELECT 1 FROM portal_sso_links l WHERE l.token_hash=? AND l.expires_at>?
 AND l.session_id=security_sessions.id AND l.user_sub=security_sessions.user_sub)`;
const validTime=x=>Number.isSafeInteger(x)&&x>0;
const validRoles=roles=>Array.isArray(roles)&&roles.every(x=>typeof x==='string'&&/^\d{17,20}$/.test(x));
function unavailable(){throw Error('unverified');}

export async function portalRead(env,identity,lookup) {
  const db=requireDb(env), hash=identity.hash;
  async function read(allowBoundary=true) {
    const now=Date.now();
    const row=await (hash
      ? db.prepare(linkRead).bind(now-ttl,now,hash)
      : db.prepare(directRead).bind(now-ttl,now,identity.sid,identity.sub)).first();
    if (!row) unavailable();
    const at=Date.now();
    if (hash && (!validTime(row.link_expiry)||row.link_expiry<=at)) return {missing:true};
    if (!row.id||!row.user_sub||!validTime(row.expires_at)||row.expires_at<=at) return {roles:null};
    if (identity.owner !== undefined && row.user_sub !== identity.owner) return {roles:null};
    if (!validTime(row.checked_at)||row.checked_at>at) unavailable();
    if (at-row.checked_at>=ttl) {
      // Crossed the cutoff while awaiting D1. Project the credential once at the new instant.
      if (allowBoundary && row.checked_at>now-ttl) return read(false);
      if (!row.token) unavailable();
      return {due:row};
    }
    const roles=JSON.parse(row.role_ids);
    if (!validRoles(roles)) unavailable();
    return {roles};
  }
  const first=await read();
  if (!first.due) return first;
  const row=first.due, started=Date.now();
  const roles=await lookup(env,row.token);
  if (roles!==null && !validRoles(roles)) unavailable();
  const at=Date.now(),guard=active+(hash?linked:'');
  const args=[row.id,row.user_sub,row.checked_at,at,...(hash?[hash,at]:[])];
  if (roles===null) {
    await db.prepare('DELETE FROM security_sessions'+guard).bind(...args).run();
    return {roles:null};
  }
  const change=await db.prepare('UPDATE security_sessions SET role_ids=?,checked_at=?'+guard)
    .bind(JSON.stringify(roles),at,...args).run();
  if (change.meta.changes===1) {
    await recordMembership(db,env,row.user_sub,roles,{sid:row.id,checkedAt:started,provisioned:true});
  }
  // Retain the existing compare-and-set. Never grant from an outdated response.
  const current=await read(false);
  if (current.due) unavailable();
  return current;
}
