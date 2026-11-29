// Retired (owner decision 2026-11-18: Erkul data and API are no longer used).
// Running the old pipeline would overwrite game-file ShipDB data and Korean descriptions
// with stale Erkul-era values and could call the Erkul CDN. The previous implementation
// is in git history (git log -- scripts/erkul/classify-new-ship-candidates.mjs).
console.error('scripts/erkul/classify-new-ship-candidates.mjs is retired: Erkul sync is no longer used. Rebuild ship data with npm run shipdb:canonical:build (game cache + Korean patch); see docs/OPERATIONS_RUNBOOK.md.');
process.exitCode = 1;
