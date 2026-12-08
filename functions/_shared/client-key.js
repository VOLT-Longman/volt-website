// 접속 주소를 한도 기록용 열쇠로 바꾼다. IPv6는 /64 단위로 묶는다(한 사람이 주소를 바꿔 가며 한도를 피하지 못하게).
export function clientKey(ip) {
  const value = String(ip || '').trim().toLowerCase();
  // IPv4 and IPv4-mapped addresses stay exact.
  if (!value.includes(':') || value.includes('.')) return value || 'unknown';
  const halves = value.split('%')[0].split('::');
  if (halves.length > 2) return value;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const groups = [...left, ...Array(halves.length === 2 ? Math.max(0, 8 - left.length - right.length) : 0).fill('0'), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return value;
  return groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':') + '::/64';
}
