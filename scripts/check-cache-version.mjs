// Cache-version guard (CI). Returning visitors get js/css/html/data through the service worker
// cache and /data/* is served immutable, so a change that ships without a new CACHE_VERSION in
// sw.js may stay invisible to them. Bump with: node scripts/update-cache-version.js YYYYMMDD-NN
//
// Usage:
//   node scripts/check-cache-version.mjs                 # ?v= consistency only (no base)
//   node scripts/check-cache-version.mjs --base <rev> [--head <rev>]
//
// 1. Every ?v= query in the tracked HTML files must equal sw.js CACHE_VERSION (working tree).
// 2. With --base: if any cached path changed between base and head, CACHE_VERSION in sw.js
//    must differ between base and head. An all-zero base (new branch) skips this step.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const CACHED_PATH = /^(?:js\/|css\/|data\/|guide\/|admin\/|index\.html$|sw\.js$)/;
const versionOf = (source) => source.match(/const CACHE_VERSION = '([^']+)';/)?.[1];

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const problems = [];
const current = versionOf(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'));
if (!current) problems.push('sw.js: CACHE_VERSION not found');

const htmlFiles = git('ls-files', '-z', '--', '*.html').split('\0').filter(Boolean);
let references = 0;
for (const file of htmlFiles) {
  const html = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  for (const [, version] of html.matchAll(/\?v=([\w.-]+)/g)) {
    references++;
    if (version !== current) problems.push(`${file}: ?v=${version} differs from sw.js CACHE_VERSION ${current}`);
  }
}

const base = argument('--base');
const head = argument('--head') || 'HEAD';
let diffNote = 'no --base given: changed-file check skipped';
if (base !== undefined) {
  for (const rev of [base, head]) if (!/^[\w./^~][\w./^~-]*$/.test(rev || '')) throw new Error(`Invalid revision: ${rev}`);
  let baseExists = true;
  try { execFileSync('git', ['cat-file', '-e', `${base}^{commit}`], { cwd: root, stdio: 'ignore' }); } catch { baseExists = false; }
  if (/^0+$/.test(base)) {
    diffNote = 'base is the all-zero SHA (new branch): changed-file check skipped';
  } else if (!baseExists) {
    // e.g. the previous tip was force-pushed away. Do not block the release on a missing object.
    console.log(`::warning::Base ${base} is not in this clone; changed-file cache-version check skipped.`);
    diffNote = `base ${base} not found: changed-file check skipped`;
  } else {
    const changed = git('diff', '--name-only', '--no-renames', base, head, '--').split('\n').filter((file) => CACHED_PATH.test(file));
    if (!changed.length) {
      diffNote = `no cached paths changed since ${base}`;
    } else {
      const before = versionOf(git('show', `${base}:sw.js`));
      const after = versionOf(git('show', `${head}:sw.js`));
      if (before === after) {
        const list = changed.slice(0, 20).map((file) => `  - ${file}`).join('\n');
        problems.push(`${changed.length} cached file(s) changed since ${base} but sw.js CACHE_VERSION is still ${after}:\n${list}${changed.length > 20 ? '\n  - ...' : ''}\n`
          + '  Run: node scripts/update-cache-version.js YYYYMMDD-NN');
      } else {
        diffNote = `${changed.length} cached file(s) changed and CACHE_VERSION moved ${before} -> ${after}`;
      }
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`OK: ${references} ?v= references in ${htmlFiles.length} HTML files match CACHE_VERSION ${current}; ${diffNote}.`);
}
