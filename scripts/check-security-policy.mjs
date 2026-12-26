import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\0').filter(Boolean);
const textExtensions = /\.(?:m?js|cjs|ts|tsx|jsx|json|jsonl|yaml|yml|toml|html|htm|css|svg|xml|md|mdx|txt|ini|conf|cfg|sh|ps1|py|sql|env|pem|key|properties|csv)$/i;
const allowedEnv = new Set(['.env.example', '.env.sample', '.env.template', '.dev.vars.example', '.dev.vars.sample', '.dev.vars.template']);
const patterns = [
    ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{70,255})\b/],
    ['Cloudflare account token', /\bcfat_[A-Za-z0-9_-]{30,255}\b/],
    ['AWS access key identifier', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
    ['private key material', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{24,}/],
];
let scanned = 0;
let large = 0;
const findings = [];
for (const file of tracked) {
    const basename = path.posix.basename(file);
    if ((/^\.env(?:\.|$)/i.test(basename) || /^\.dev\.vars(?:\.|$)/i.test(basename)) && !allowedEnv.has(basename)) {
        findings.push({ category: 'tracked credential configuration', file });
    }
    if (/^(?:id_rsa|id_ed25519|id_ecdsa)$/.test(basename) || /\.(?:p12|pfx)$/i.test(basename)) {
        findings.push({ category: 'tracked private key container', file });
    }
    if (!textExtensions.test(file) && !/^(?:Dockerfile|Makefile|_headers|_redirects|\.gitignore)$/i.test(basename)) continue;
    const local = path.resolve(root, file);
    if (!local.startsWith(root + path.sep)) throw Error('Invalid tracked path');
    const stat = lstatSync(local);
    if (!stat.isFile() || stat.isSymbolicLink()) {
        findings.push({ category: 'unreadable textual entry', file });
        continue;
    }
    if (stat.size > 32 * 1024 * 1024) { large++; continue; }
    const contents = readFileSync(local, 'utf8');
    scanned++;
    for (const [category, pattern] of patterns) {
        if (pattern.test(contents)) findings.push({ category, file });
    }
}
console.log(JSON.stringify({ scannedTextFiles: scanned, oversizedTextFiles: large, findings: findings.length }));
// No matching values, code lines, headers, or credential material are printed.
for (const entry of findings) console.error(JSON.stringify(entry));
if (findings.length || large) process.exitCode = 1;
