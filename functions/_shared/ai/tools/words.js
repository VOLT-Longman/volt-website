// VOLT AI — small readers for numbers a member types into a question ("S2", "200만", "2인", "100scu").
// They only feed tool arguments (sizes, limits); nothing here is ever shown as a fact.

// "s3 리피터", "2 사이즈", "사이즈 2", "크기 2", "2크기", "size 2" -> 3, 2, 2, 2, 2, 2. null when the text names no size.
// 크기 is the word the answers themselves print for a part size.
export function readSize(text) {
  const source = String(text ?? '').toLowerCase();
  const match = /(?:^|[^a-z0-9])s\s?(\d{1,2})(?![0-9a-z])/.exec(source) || /(?<![\d.])(\d{1,2})\s*(?:사이즈|싸이즈|크기)/.exec(source) || /(?:사이즈|싸이즈|크기|size)\s*(\d{1,2})(?!\d)/.exec(source);
  if (!match) return null;
  const size = Number(match[1]);
  return size >= 0 && size <= 12 ? size : null;
}

const KOREAN_UNITS = [['억', 1e8], ['천만', 1e7], ['백만', 1e6], ['만', 1e4]];
const MONEY_CONTEXT = /있|예산|이하|이내|안쪽|으로|로\s|갖고|가지고|들고|밖에|budget|under|below|less than|afford|within|have|got|max|up to/i;

// "200만 있음", "1.5억 이하", "2m budget", "under 2,000,000 aUEC" -> aUEC. null when no budget is stated.
export function readBudget(text) {
  const source = String(text ?? '').toLowerCase();
  if (!MONEY_CONTEXT.test(source)) return null;
  let total = 0;
  let rest = source;
  for (const [unit, factor] of KOREAN_UNITS) {
    const match = new RegExp(`([0-9]+(?:[.][0-9]+)?) *${unit}`).exec(rest);
    if (!match) continue;
    total += Number(match[1]) * factor;
    rest = rest.slice(0, match.index) + ' ' + rest.slice(match.index + match[0].length);
  }
  if (!total) {
    const short = /(\d+(?:\.\d+)?)\s*(m|mil|million|k)\b/.exec(source);
    if (short) total = Number(short[1]) * (short[2] === 'k' ? 1e3 : 1e6);
  }
  if (!total) {
    const plain = /(\d{1,3}(?:,\d{3})+|\d{5,})\s*(?:a?uec|크레딧|원)?/.exec(source);
    if (plain) total = Number(plain[1].replace(/,/g, ''));
  }
  total = Math.round(total);
  return total >= 1000 && total <= 2e9 ? total : null;
}

// "혼자", "2인 이하", "3명까지", "2 crew" -> largest crew. null when not stated.
export function readMaxCrew(text) {
  const source = String(text ?? '').toLowerCase();
  const match = /(\d{1,2})\s*(?:인승|인|명)/.exec(source) || /(\d{1,2})\s*(?:-|\s)?(?:crew|people|players?|persons?|man|seats?)\b/.exec(source) || /crew (?:of |size )?(\d{1,2})\b/.exec(source);
  if (match) return Number(match[1]) >= 1 ? Number(match[1]) : null;
  return /혼자|솔로|\bsolo\b|\balone\b|by myself|single[- ]?(?:seat|crew|pilot)/.test(source) ? 1 : null;
}

// "100scu 넘는", "화물 96 SCU 이상", "at least 500 scu" -> smallest hold. null when not stated or when it is an upper limit.
export function readMinCargo(text) {
  const source = String(text ?? '').toLowerCase();
  const match = /(\d[\d,]*)\s*scu/.exec(source);
  if (!match) return null;
  const after = source.slice(match.index + match[0].length, match.index + match[0].length + 12);
  if (/^\s*(이하|미만|보다\s*작|under|or less|max)/.test(after)) return null;
  const value = Number(match[1].replace(/,/g, ''));
  return value >= 1 && value <= 99999 ? value : null;
}

// "연료 얼마나 들어가", "how much fuel does it hold": the fuel tanks. Fuel and cargo are both counted in SCU,
// so a fuel question must never be answered with the cargo hold (find_ship answers it, focus fuel).
export const FUEL_WORD = /연료|\bfuel\b/i;
export const CARGO_WORD = /화물|적재|짐칸|상자|박스|컨테이너|그리드|\b(cargo|box|boxes|crate|crates|container|containers|grids?|freight)\b/i;

// "화물 얼마나 실려?", "화물 얼마야", "몇 SCU": how much a ship carries. "얼마" here is an amount, not a price.
export const CARGO_AMOUNT = /(화물|적재|짐|scu)[^.?!]{0,10}(얼마|몇|많이)|얼마나\s*(실|들어|싣|적재)|몇\s*scu|how much (cargo|can (it|she|the|a|an)\b[^?]{0,24}(carry|hold|haul))|how many scu|cargo (capacity|size|space)/i;

// The cargo box sizes the game uses.
export const BOX_SIZES = [1, 2, 4, 8, 16, 24, 32];
export function readBoxSize(text) {
  const source = String(text ?? '').toLowerCase();
  const match = /(\d{1,2})\s*scu\s*(?:짜리|상자|박스|컨테이너|box|boxes|crate|crates|container|containers)/.exec(source) || /(\d{1,2})\s*(?:짜리)\s*(?:상자|박스)/.exec(source);
  const value = match ? Number(match[1]) : null;
  return BOX_SIZES.includes(value) ? value : null;
}
