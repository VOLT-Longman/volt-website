-- wave4:build-votes
-- 빌드 모음(shared_builds)에 대한 멤버 추천. Idempotent(CREATE ... IF NOT EXISTS).
-- 추천한 사람(user_sub)은 로그인 세션에서만 정한다(요청 본문 값은 쓰지 않는다). 규칙은 functions/_shared/shared-builds.js.
-- 한 멤버가 한 빌드에 한 번만 추천한다(PRIMARY KEY). 추천 수는 따로 저장하지 않고 이 테이블을 세어 낸다.
-- 빌드별로 세는 조회는 PRIMARY KEY(build_id가 앞 열)가 그대로 받으므로 따로 인덱스를 두지 않는다.
-- 누가 추천했는지는 어떤 응답에도 내보내지 않는다(수와 "내가 추천했는지"만).
-- 자기 빌드·숨겨진 빌드는 추천할 수 없다(API가 INSERT 조건으로 지킨다).
-- 빌드가 지워지면 아래 트리거가 그 빌드의 추천도 지운다.
-- 운영 D1 적용은 소유자 승인 후에만 한다. 적용 전에는 목록·상세가 추천 없이 지금처럼 동작하고 화면은 추천 단추를 숨긴다.
CREATE TABLE IF NOT EXISTS build_votes (
  build_id TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (build_id, user_sub)
);

CREATE TRIGGER IF NOT EXISTS build_votes_build_delete AFTER DELETE ON shared_builds
BEGIN
  DELETE FROM build_votes WHERE build_id = OLD.id;
END;

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0023', datetime('now'));
