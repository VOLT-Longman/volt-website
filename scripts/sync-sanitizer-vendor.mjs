import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const verify = process.argv.includes('--verify');
const target = path.join(root, 'assets/vendor/dompurify');
const files = [['dist/purify.min.js', 'purify.min.js'], ['LICENSE', 'LICENSE'], ['LICENSE-MPL', 'LICENSE-MPL']];
if (!verify) await mkdir(target, { recursive: true });
for (const [sourceName, file] of files) {
    const source = await readFile(path.join(root, 'node_modules/dompurify', sourceName));
    const dest = path.join(target, file);
    if (verify) {
        if (!source.equals(await readFile(dest))) throw new Error(`Vendor mismatch: ${file}`);
    } else await writeFile(dest, source);
}
console.log(`DOMPurify vendor ${verify ? 'verified' : 'copied'} (${files.length} exact package files).`);
