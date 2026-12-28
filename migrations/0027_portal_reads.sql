-- Standalone alternative to the earlier experimental 0027. Never stack the two.
-- Apply in one transaction after 0026. Require both version records in preflight.
CREATE TABLE IF NOT EXISTS portal_sso_codes (code_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_sub TEXT NOT NULL, challenge TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS portal_sso_links (token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL, user_sub TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS portal_code_session ON portal_sso_codes(session_id,user_sub);
CREATE INDEX IF NOT EXISTS portal_link_session ON portal_sso_links(session_id,user_sub);
CREATE INDEX IF NOT EXISTS portal_code_expiry ON portal_sso_codes(expires_at);
CREATE INDEX IF NOT EXISTS portal_link_expiry ON portal_sso_links(expires_at);
CREATE INDEX IF NOT EXISTS security_session_expiry ON security_sessions(expires_at);
CREATE INDEX IF NOT EXISTS security_session_membership ON security_sessions(user_sub,checked_at);
CREATE INDEX IF NOT EXISTS security_revocation_expiry ON security_revoked_sessions(expires_at);
CREATE INDEX IF NOT EXISTS security_limit_reset ON security_limits(reset_at);
CREATE TABLE IF NOT EXISTS portal_read_schema (version INTEGER PRIMARY KEY CHECK(version=1));
INSERT OR IGNORE INTO portal_read_schema(version) SELECT 1
 WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE id='0027')
 AND (SELECT COUNT(*) FROM schema_migrations WHERE id IN ('0013','0018','0025','0026'))=4
 AND EXISTS (SELECT 1 FROM sqlite_master WHERE name='member_role_lapses' AND type='table');
INSERT OR IGNORE INTO schema_migrations(id,applied_at) SELECT '0027',datetime('now')
 WHERE EXISTS (SELECT 1 FROM portal_read_schema WHERE version=1);
