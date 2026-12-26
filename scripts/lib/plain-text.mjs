// Data builders produce plain text, never trusted HTML. Keep rendering-layer escaping.
export function stripMarkupText(value) {
    if (typeof value !== 'string') return '';
    const parts = [];
    let pos = 0;
    while (pos < value.length) {
        const open = value.indexOf('<', pos);
        if (open === -1) { parts.push(value.slice(pos)); break; }
        parts.push(value.slice(pos, open));
        const close = value.indexOf('>', open + 1);
        if (close === -1) { parts.push(value.slice(open + 1).replaceAll('<', '')); break; }
        pos = close + 1;
    }
    return parts.join('');
}
export function isBarePlaceholderText(value) {
    if (typeof value !== 'string') return false;
    let pos = 0;
    let seen = false;
    while (pos < value.length) {
        while (pos < value.length && /\s/.test(value[pos])) pos++;
        if (pos === value.length) return seen;
        if (value[pos++] !== '{') return false;
        while (pos < value.length && value[pos] !== '}') {
            if (value[pos] === '{') return false;
            pos++;
        }
        if (pos >= value.length) return false;
        pos++;
        seen = true;
    }
    return seen;
}
