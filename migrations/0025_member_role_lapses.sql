-- 역할 잃은 회원 가리기. Idempotent(CREATE ... IF NOT EXISTS).
-- 로그인하거나 역할을 다시 확인했을 때 함대 Discord의 커뮤니티 역할과 함대원 역할이 모두 없는 것으로 확인된 계정을 적는다.
-- 이 표에 있는 계정의 공유 빌드·보유 함선·작전 배치·일정 참가 수·댓글 이름은 다른 사람에게 보이지 않는다(본인에게는 보인다).
-- 자료는 지우지 않는다. 역할을 다시 받은 것이 확인되면 줄이 지워지고 모든 것이 그대로 돌아온다.
-- 규칙은 functions/_shared/member-lapses.js. 표가 없으면(이 파일 미적용) 코드는 예전과 똑같이 동작한다.
-- 운영 D1 적용은 소유자 승인 후에만 한다.
CREATE TABLE IF NOT EXISTS member_role_lapses (
  user_sub TEXT PRIMARY KEY,
  lapsed_at TEXT NOT NULL
);

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0025', datetime('now'));
