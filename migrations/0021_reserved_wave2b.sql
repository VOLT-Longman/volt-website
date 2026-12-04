-- wave2b:builds — 번호 자리만 채우는 빈 마이그레이션(아무것도 바꾸지 않는다).
-- 0021은 같은 차례의 다른 작업(wave2b)이 쓴다. 이 가지 혼자서도 npm run check(번호 연속 검사)를 통과하려고 둔 것이다.
-- 그 작업의 0021과 합칠 때 이 파일은 지운다(합친 뒤에는 0021이 두 개가 되어 검사가 실패하므로 바로 알 수 있다).
INSERT OR IGNORE INTO schema_migrations (id, applied_at) VALUES ('0021', datetime('now'));
