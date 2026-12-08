import { error } from './http.js';
import { securityDb } from './security-store.js';

// Reserve capacity atomically before side effects; KV cannot provide this guarantee.
// cost: 한 번에 잡을 칸 수(기본 1). 전부 들어갈 때만 잡는다 — 일부만 잡히는 일은 없다.
export async function checkRateLimit(env, key, { limit, windowSeconds, cost = 1 }) {
  const db = await securityDb(env);
  const now = Date.now();
  const row = await db.prepare(`INSERT INTO security_limits (key, count, reset_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN reset_at <= ? THEN ? ELSE count + ? END,
      reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
    WHERE reset_at <= ? OR count + ? <= ? RETURNING reset_at`)
    .bind(key, cost, now + windowSeconds * 1000, now, cost, cost, now, now, cost, limit).first();
  let released = false;
  return {
    limited: !row,
    commit: async () => {}, // Compatibility: reservation is already committed.
    async release() {
      if (!row || released) return;
      released = true;
      await db.prepare('UPDATE security_limits SET count = max(0, count - ?) WHERE key = ? AND reset_at = ?')
        .bind(cost, key, row.reset_at).run();
    }
  };
}
export async function enforceRateLimit(env, key, options) {
  const gate = await checkRateLimit(env, key, options);
  return gate.limited ? error('Too many requests', 429) : null;
}
