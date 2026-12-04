-- wave2b:roster
-- 함대 보유 함선(member_ships)과 일정별 작전 배치(event_ship_assignments). Idempotent(CREATE ... IF NOT EXISTS).
-- 소유자(user_sub)는 로그인 세션에서만 정한다(요청 본문 값은 쓰지 않는다). 규칙은 functions/_shared/fleet-roster.js.
-- member_ships
--   units: 같은 함선 보유 수(1~99). note: 짧은 메모(60자 이하).
--   show_name: 다른 커뮤니티 멤버에게 이름을 보여도 된다는 본인 선택(기본 0 = 숨김).
--   display_name: show_name = 1일 때만 저장하는 Discord 표시 이름 사본. 숨김으로 바꾸면 API가 NULL로 지운다.
--   멤버당 함선 100종 상한은 API가 INSERT 조건으로 지킨다.
-- event_ship_assignments
--   일정(events.id)마다 멤버가 가져갈 함선과 맡을 역할(30자 이하). 멤버·일정당 5척 상한은 API가 지킨다.
--   display_name은 운영진이 배치를 짜는 데 쓰는 사본이다. 다른 멤버에게는 show_name = 1일 때만 보인다.
--   일정이 지워지면 아래 트리거가 그 일정의 배치도 지운다.
-- 운영 D1 적용은 소유자 승인 후에만 한다. 적용 전에도 API는 "아직 사용할 수 없음"으로 답하고 화면은 조용히 숨긴다.
CREATE TABLE IF NOT EXISTS member_ships (
  user_sub TEXT NOT NULL,
  ship_id TEXT NOT NULL CHECK (length(ship_id) BETWEEN 1 AND 80),
  units INTEGER NOT NULL DEFAULT 1 CHECK (units BETWEEN 1 AND 99),
  note TEXT CHECK (note IS NULL OR length(note) <= 60),
  show_name INTEGER NOT NULL DEFAULT 0 CHECK (show_name IN (0, 1)),
  display_name TEXT CHECK (display_name IS NULL OR length(display_name) <= 64),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_sub, ship_id)
);

CREATE INDEX IF NOT EXISTS idx_member_ships_ship ON member_ships (ship_id);

CREATE TABLE IF NOT EXISTS event_ship_assignments (
  event_id TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  ship_id TEXT NOT NULL CHECK (length(ship_id) BETWEEN 1 AND 80),
  role TEXT CHECK (role IS NULL OR length(role) <= 30),
  show_name INTEGER NOT NULL DEFAULT 0 CHECK (show_name IN (0, 1)),
  display_name TEXT CHECK (display_name IS NULL OR length(display_name) <= 64),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (event_id, user_sub, ship_id)
);

CREATE INDEX IF NOT EXISTS idx_event_ship_assignments_user ON event_ship_assignments (user_sub);

CREATE TRIGGER IF NOT EXISTS event_ship_assignments_event_delete AFTER DELETE ON events
BEGIN
  DELETE FROM event_ship_assignments WHERE event_id = OLD.id;
END;

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0021', datetime('now'));
