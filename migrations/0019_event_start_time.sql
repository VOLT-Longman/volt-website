-- 일정 시작 시각(선택). 한국 시간 'HH:MM' 문자열, 없으면 NULL.
-- ALTER TABLE ADD COLUMN이라 재실행하면 duplicate column name 오류가 난다(한 번만 적용).
-- 코드는 이 컬럼이 없어도 동작한다: 읽기는 빈 값, 저장은 시각만 빼고 성공한다.
ALTER TABLE events ADD COLUMN start_time TEXT;

-- 변경 이력 트리거는 컬럼을 이름으로 나열하므로(0016), start_time을 포함해 다시 만든다.
DROP TRIGGER IF EXISTS cms_history_events_create;
CREATE TRIGGER cms_history_events_create AFTER INSERT ON events
BEGIN
 INSERT INTO cms_history(collection,item_id,action,before_json,after_json,actor)
 VALUES ('events', NEW.id, 'create', NULL, json_object('id', NEW.id, 'title', NEW.title, 'description', NEW.description, 'type', NEW.type, 'status', NEW.status, 'date_label', NEW.date_label, 'event_date', NEW.event_date, 'published', NEW.published, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at, 'translations_json', NEW.translations_json, 'start_time', NEW.start_time), COALESCE((SELECT actor FROM cms_write_context WHERE id=1),'unattributed'));
END;

DROP TRIGGER IF EXISTS cms_history_events_update;
CREATE TRIGGER cms_history_events_update AFTER UPDATE ON events
BEGIN
 INSERT INTO cms_history(collection,item_id,action,before_json,after_json,actor)
 VALUES ('events', NEW.id, 'update', json_object('id', OLD.id, 'title', OLD.title, 'description', OLD.description, 'type', OLD.type, 'status', OLD.status, 'date_label', OLD.date_label, 'event_date', OLD.event_date, 'published', OLD.published, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at, 'translations_json', OLD.translations_json, 'start_time', OLD.start_time), json_object('id', NEW.id, 'title', NEW.title, 'description', NEW.description, 'type', NEW.type, 'status', NEW.status, 'date_label', NEW.date_label, 'event_date', NEW.event_date, 'published', NEW.published, 'created_at', NEW.created_at, 'updated_at', NEW.updated_at, 'translations_json', NEW.translations_json, 'start_time', NEW.start_time), COALESCE((SELECT actor FROM cms_write_context WHERE id=1),'unattributed'));
END;

DROP TRIGGER IF EXISTS cms_history_events_delete;
CREATE TRIGGER cms_history_events_delete AFTER DELETE ON events
BEGIN
 INSERT INTO cms_history(collection,item_id,action,before_json,after_json,actor)
 VALUES ('events', OLD.id, 'delete', json_object('id', OLD.id, 'title', OLD.title, 'description', OLD.description, 'type', OLD.type, 'status', OLD.status, 'date_label', OLD.date_label, 'event_date', OLD.event_date, 'published', OLD.published, 'created_at', OLD.created_at, 'updated_at', OLD.updated_at, 'translations_json', OLD.translations_json, 'start_time', OLD.start_time), NULL, COALESCE((SELECT actor FROM cms_write_context WHERE id=1),'unattributed'));
END;

INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0019', datetime('now'));
