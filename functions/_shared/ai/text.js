// VOLT AI — small text helpers shared by the resolver, planner and validators.
// Pure functions only; no I/O.

// Lower-case letters, digits and Hangul syllables only. The names index stores keys in this form.
export function normalizeKey(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
}

export function clip(value, max) {
  const text = String(value ?? '');
  return text.length > max ? text.slice(0, Math.max(0, max - 1)).trimEnd() + '…' : text;
}

// Text that goes into a model prompt as data. Angle brackets are replaced so the text can never
// close or open one of our own data sections, and control characters are removed.
export function promptData(value, max = 1500) {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.charCodeAt(0);
    if (char === '<') out += '‹';
    else if (char === '>') out += '›';
    else if (code < 32 && char !== '\n' && char !== '\t') out += ' ';
    else if (code === 127) out += ' ';
    else out += char;
  }
  return clip(out, max);
}

export function byteLength(text) {
  return new TextEncoder().encode(String(text ?? '')).byteLength;
}

// base64url without padding, for the state token.
export function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch (_error) {
    return null;
  }
}
