// Shop labels from the Korean game localization (shop_name_*, Levski_Shop_Teach,
// Lorville_Destination_Teasa_Spaceport, BrightSky_Desc). Keep an unmatched UEX label intact.
const SHOPS = new Map(Object.entries({
  'New Deal': '뉴 딜', 'Astro Armada': '아스트로 아르마다', "Teach's Ship Shop": '티치의 함선 상점',
  'Platinum Bay': '플래티넘 베이', 'Teasa Spaceport': '티사 스페이스포트', 'Crusader Showroom': '크루세이더 쇼룸',
  'Live Fire Weapons': '라이브 파이어 웨폰', "Dumper's Depot": '덤퍼스 디포', 'CenterMass': '센터매스'
}).map(([en, ko]) => [en.toLowerCase(), ko]));
const places = new WeakMap();
const key = name => String(name).toLowerCase().replace(/\s/g, '');

export function shopName(ctx, value) {
  if (ctx.lang === 'en' || !value) return value;
  const index = ctx.index;
  if (index && !places.has(index)) {
    const names = new Map();
    for (const group of index.offsets || []) {
      if (group.kind !== 'place' && group.kind !== 'system') continue;
      for (let i = group.from; i < group.to; i++) {
        const [, ko, en] = index.e[i];
        if (!en || !ko) continue;
        const id = key(en);
        names.set(id, !names.has(id) || names.get(id) === ko ? ko : null);
      }
    }
    places.set(index, names);
  }
  const names = index && places.get(index);
  return value.split(' - ').map(part => SHOPS.get(part.toLowerCase()) || names?.get(key(part)) || part).join(' - ');
}
