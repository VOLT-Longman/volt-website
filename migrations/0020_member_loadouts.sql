-- wave2a:account-save
-- 멤버 계정에 저장하는 함선 로드아웃. Idempotent(CREATE ... IF NOT EXISTS).
-- 소유자(user_sub)는 로그인 세션에서만 정한다(요청 본문 값은 쓰지 않는다).
-- payload_json: { overrides, off, operation } — 서버가 모양과 크기(16,384자 이하)를 검사한 뒤 저장한다.
-- 멤버당 50개 상한은 API가 INSERT 조건으로 지킨다(같은 함선·같은 이름이면 덮어쓰기).
-- 운영 D1 적용은 소유자 승인 후에만 한다. 적용 전에도 API는 "아직 사용할 수 없음"으로 답하고 화면은 브라우저 저장만 쓴다.
CREATE TABLE IF NOT EXISTS member_loadouts (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  name TEXT NOT NULL,
  ship_id TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (length(payload_json) <= 16384),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_member_loadouts_owner_ship_name ON member_loadouts (user_sub, ship_id, name);
CREATE INDEX IF NOT EXISTS idx_member_loadouts_owner_updated ON member_loadouts (user_sub, updated_at);

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0020', datetime('now'));
