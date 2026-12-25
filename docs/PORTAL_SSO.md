# VOLT operations SSO
Two production hosts, no shared cookies, Discord credentials or D1 bindings. The public site is the authorization service. The portal uses a fixed callback, state, S256 verifier, 60-second atomically consumed hashed code, short-lived hashed opaque link and its own encrypted cookie. Role checks use original server session and Discord membership freshness (5 seconds), and the portal does not receive raw Discord tokens or official session cookies.

Production only, fail closed unless VOLT_PORTAL_SSO_ENABLED=true, VOLT_PORTAL_SSO_SECRET (random 32 bytes base64url) and explicit VOLT_PORTAL_OPS_ROLE_IDS / VOLT_PORTAL_HR_ROLE_IDS are configured.
The tables are created idempotently on first portal operation, not during ordinary website authentication. Existing Discord credentials, callback and login flow stay intact.
Test valid exchange, code replay, wrong challenge, current role revocation, expired link, missing secret, invalid state and logout. Disable flag to stop portal auth without disabling public site login.
