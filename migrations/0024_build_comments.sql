-- wave5:build-comments
-- 빌드 모음(shared_builds)에 다는 멤버 댓글. Idempotent(CREATE ... IF NOT EXISTS).
-- 쓴 사람(user_sub)은 로그인 세션에서만 정한다(요청 본문 값은 쓰지 않는다). 규칙은 functions/_shared/build-comments.js.
-- author_name은 쓸 때의 Discord 표시 이름이고, 빌드 작성자 이름과 같은 규칙으로 로그인한 커뮤니티 멤버(와 운영진)에게만 내보낸다.
-- 본문(body)은 1~500자 평문이다. 화면은 글자로만 그린다(HTML로 해석하지 않는다).
-- hidden = 1 인 댓글은 운영진에게만 "숨김"으로 보이고 다른 사람에게는 없는 것과 같다.
-- 빌드별 목록·개수는 (build_id, hidden, created_at) 인덱스가 받는다(숨기지 않은 댓글 개수와 일반 목록은 hidden까지 인덱스로 거른다).
-- 빌드가 지워지면 아래 트리거가 그 빌드의 댓글도 지운다(build_votes_build_delete와 같은 방식).
-- 운영 D1 적용은 소유자 승인 후에만 한다. 적용 전에는 목록·상세가 댓글 없이 지금처럼 동작하고 화면은 댓글 단추를 그리지 않는다.
CREATE TABLE IF NOT EXISTS build_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  build_id TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  author_name TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_build_comments_build_hidden_created ON build_comments (build_id, hidden, created_at);

CREATE TRIGGER IF NOT EXISTS build_comments_build_delete AFTER DELETE ON shared_builds
BEGIN
  DELETE FROM build_comments WHERE build_id = OLD.id;
END;

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0024', datetime('now'));
