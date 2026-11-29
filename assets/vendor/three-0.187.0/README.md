# three.js 0.187.0

Self-hosted three.js 0.187.0 (MIT), minified from the pinned npm package by `scripts/vendor-three.mjs`.
Only the files the weapon viewer (`js/gear-viewer.js`) and the star map (`js/starmap-viewer.js`) import are here.

Changes to the upstream files:

1. The bare module specifier `'three'` in the addon files is rewritten to a relative path
   (`../../../build/three.module.js`), because the site CSP (`script-src 'self'`) rules out an import map.
2. Each file is minified on its own (not bundled) with esbuild 0.28.2: `minify`, `format: 'esm'`, `legalComments: 'inline'`,
   no `target`. The npm package ships no minified builds. Module structure, export names and import paths are unchanged.

Copyright and license: the full MIT text is `LICENSE` in this folder (unchanged). Upstream `@license` comments are kept,
and every file starts with a `/*! … */` notice that names the license and points to `LICENSE`.

- Source: https://www.npmjs.com/package/three/v/0.187.0
- Refresh: `npm ci && npm run three:vendor` (then update the import paths at the top of `js/gear-viewer.js` and `js/starmap-viewer.js` if the version changed)
- Verify: `node scripts/vendor-three.mjs --verify` (included in `npm run check`) minifies the installed package again in memory
  and compares the result with these files byte for byte.

| file | upstream bytes | bytes here | rewritten imports |
|---|---:|---:|---:|
| build/three.module.js | 658900 | 376583 | 0 |
| build/three.core.js | 1474799 | 396069 | 0 |
| examples/jsm/loaders/GLTFLoader.js | 119861 | 46799 | 1 |
| examples/jsm/utils/BufferGeometryUtils.js | 39153 | 14383 | 1 |
| examples/jsm/utils/SkeletonUtils.js | 11535 | 4302 | 1 |
| examples/jsm/controls/OrbitControls.js | 40918 | 20381 | 1 |
| examples/jsm/environments/RoomEnvironment.js | 4960 | 2324 | 1 |
