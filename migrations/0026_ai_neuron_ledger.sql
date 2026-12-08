-- VOLT AI 하루 뉴런 사용량 기록. Idempotent.
-- Workers AI 무료 할당(계정 전체 하루 10,000 뉴런)을 넘지 않도록 어시스턴트 몫을 날짜별로 센다.
-- milli = 천분의 1 뉴런, calls = 모델 호출 수. 대화 내용이나 사용자 정보는 담지 않는다.
CREATE TABLE IF NOT EXISTS security_ai_neurons (day TEXT PRIMARY KEY, milli INTEGER NOT NULL, calls INTEGER NOT NULL);
INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0026', datetime('now'));
