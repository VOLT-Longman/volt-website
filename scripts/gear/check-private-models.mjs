import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
const tracked = git('ls-files');
// --full-history: without it, a file added and deleted on a side branch that was merged with
// --no-ff is simplified away while its blob is still pushed. Pathspecs and names are case-insensitive (.GLB).
const history = git('log', '--full-history', '--format=', '--name-only', 'HEAD', '--', ':(icase)assets/models/gear', ':(icase)*.glb');
if (/^assets\/models\/gear\//im.test(tracked) || /^.+\.glb$/im.test(tracked) || history.trim()) {
  throw new Error('Private models appear in tracked files or reachable branch history. Do not push.');
}
console.log('No private gear models or GLB files in tracked files or reachable branch history.');
