-- wave2b:builds
-- 빌드 모음(멤버가 공개한 로드아웃)과 임원진 추천. Idempotent(CREATE ... IF NOT EXISTS).
-- 소유자(user_sub)는 로그인 세션에서만 정한다(요청 본문 값은 쓰지 않는다).
-- author_name: 작성자가 "이름 표시"를 고른 경우에만 그때의 Discord 표시 이름을 저장한다. 고르지 않으면 NULL(화면은 "VOLT 멤버").
--              이름은 로그인한 커뮤니티 멤버에게만 보여 준다(손님 목록에는 이름을 싣지 않는다).
-- payload_json: { overrides, off, operation } — 계정 로드아웃(member_loadouts)과 같은 검사·같은 상한(16,384자).
-- game_build: 공개할 때 로드아웃 자료의 게임 빌드(예: 4.10.201.48085). 지금 자료보다 이전이면 화면이 "이전 빌드 기준"으로 표시한다.
-- staff_pick · pick_note: 관리자(CMS)만 바꾼다. hidden: 관리자가 숨긴 빌드(공개 목록·상세에서 빠지고 작성자 본인에게만 보인다).
-- 멤버당 20개 상한은 API가 INSERT 조건으로 지킨다(숨겨진 빌드도 센다).
-- 운영 D1 적용은 소유자 승인 후에만 한다. 적용 전에는 API가 "아직 사용할 수 없음"으로 답하고 화면은 조용히 숨긴다.
CREATE TABLE IF NOT EXISTS shared_builds (
  id TEXT PRIMARY KEY,
  user_sub TEXT NOT NULL,
  author_name TEXT CHECK (author_name IS NULL OR length(author_name) <= 40),
  ship_id TEXT NOT NULL,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 300),
  purpose TEXT NOT NULL CHECK (purpose IN ('combat', 'cargo', 'mining', 'exploration', 'rescue', 'racing', 'other')),
  payload_json TEXT NOT NULL CHECK (length(payload_json) <= 16384),
  changed_count INTEGER NOT NULL DEFAULT 0,
  game_build TEXT,
  staff_pick INTEGER NOT NULL DEFAULT 0 CHECK (staff_pick IN (0, 1)),
  pick_note TEXT NOT NULL DEFAULT '' CHECK (length(pick_note) <= 200),
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shared_builds_public ON shared_builds (hidden, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_builds_ship ON shared_builds (hidden, ship_id, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_builds_pick ON shared_builds (hidden, staff_pick, created_at);
CREATE INDEX IF NOT EXISTS idx_shared_builds_owner ON shared_builds (user_sub, created_at);

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0022', datetime('now'));
