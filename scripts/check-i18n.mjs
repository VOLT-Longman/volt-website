import { readdirSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../js/i18n.js', import.meta.url), 'utf8');
const context = { window: {}, document: { readyState: 'loading', addEventListener() {} } };
runInNewContext(source.replace('const STRINGS = {', 'const STRINGS = window.translationDictionary = {'), context);
const { ko, en } = context.window.translationDictionary;
const problems = [];
for (const key of new Set([...Object.keys(ko), ...Object.keys(en)])) {
    if (!ko[key] || !en[key]) problems.push(`Missing KO/EN text: ${key}`);
}
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
for (const match of html.matchAll(/data-i18n(?:-html|-aria-label|-placeholder|-title|-alt)?="([^"]+)"/g)) {
    if (!ko[match[1]] || !en[match[1]]) problems.push(`Unknown static translation key: ${match[1]}`);
}
// Literal keys passed to the dictionary wrappers in js/ must exist (a missing key renders the raw
// key or the KO fallback in English). Wrappers: window.VOLT_I18N.t, i18nT, and per-file functions
// that pass their first parameter straight to one of those (e.g. `function t(key, fallback)`).
const wrapperCall = (names) => new RegExp(`(?:VOLT_I18N\\??\\.t\\??\\.?|\\b(?:${[...names].join('|')}))\\(\\s*(['"])([A-Za-z][\\w-]*(?:\\.[\\w-]+)+)\\1`, 'g');
let codeKeys = 0;
const jsDir = new URL('../js/', import.meta.url);
for (const file of readdirSync(jsDir).filter((name) => name.endsWith('.js') && name !== 'i18n.js')) {
    const code = readFileSync(new URL(file, jsDir), 'utf8');
    const names = new Set(['i18nT']);
    for (const match of code.matchAll(/\b(\w+)\s*=\s*(?:deps\.t|window\.VOLT_I18N\??\.t)\s*;/g)) names.add(match[1]);
    for (let grew = true; grew;) {
        grew = false;
        const forwards = (param, body) => new RegExp(`(?:VOLT_I18N\\??\\.t\\??\\.?|\\b(?:${[...names].join('|')}))\\(\\s*${param}\\s*[,)]`).test(body);
        for (const match of code.matchAll(/function\s+(\w+)\s*\(\s*(\w+)[^)]*\)\s*\{([^}]{0,300})/g)) {
            if (!names.has(match[1]) && forwards(match[2], match[3])) { names.add(match[1]); grew = true; }
        }
        for (const match of code.matchAll(/(?:const|let)\s+(\w+)\s*=\s*\(\s*(\w+)[^)]*\)\s*=>([^\n;]{0,200})/g)) {
            if (!names.has(match[1]) && forwards(match[2], match[3])) { names.add(match[1]); grew = true; }
        }
    }
    for (const match of code.matchAll(wrapperCall(names))) {
        codeKeys++;
        if (!ko[match[2]] || !en[match[2]]) problems.push(`Unknown translation key in js/${file}: ${match[2]}`);
    }
}
let headings = 0;
for (const section of html.matchAll(/<div class="section-header">([\s\S]*?)<\/div>/g)) {
    const heading = section[1].match(/<h2([^>]*)>([\s\S]*?)<\/h2>/);
    if (!heading) continue;
    headings++;
    const decoded = heading[2].replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)));
    if (/[가-힣]/.test(decoded) && !/data-i18n(?:-html)?=/.test(heading[1])) problems.push(`Untranslated section heading: ${decoded}`);
}
if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
else console.log(`OK: KO/EN ${Object.keys(ko).length} dictionary keys, static references, ${codeKeys} literal keys in js/ and ${headings} section headings verified (CMS content is checked separately)`);
