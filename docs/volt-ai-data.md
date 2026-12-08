# VOLT AI lookup files: the data contract

`data/ai/**` holds the small lookup files the VOLT AI Pages Function reads. Tool builders code against this
page. The files are written by `scripts/ai/build-ai-indexes.mjs` from the repo's own data and are never edited
by hand: fix the source data or the build script, then rebuild.

```
npm run ai:index          # rebuild data/ai/**
npm run ai:index:check    # exit 1 when data/ai/** differs from a fresh build (also part of `npm run check`)
node scripts/ai/build-ai-indexes.mjs --report   # sizes and parse times
node --test tests/functions/ai-indexes.test.mjs
```

A game patch refresh rebuilds these files by itself: `ai-index` is the last step of `npm run gamedata:refresh`
(`scripts/gamedata/refresh-all.mjs`). The step reads only files in this repository, so it runs after every
extraction step and stops when the sources disagree on `gameVersion`. Outside a refresh, run
`npm run ai:index` (no game files needed).

## 1. Why these files exist

A Pages Function on Workers Free has about 10 ms of CPU per request. `data/contracts/missions.json` alone takes
longer than that to parse, and the mission, blueprint and mining files are index-compressed shapes that only
the browser screens decode. The build script decodes them once and writes per-topic files that each parse in
under 2 ms on the build PC.

Rules for a Function:

1. Read at most **two** files per question: usually `names.json` plus one topic file. Every topic file is
   self-contained for its topic (names, labels and joins it needs are inside it).
2. Never parse `data/contracts/missions.json`, `data/loadout/items.json`, `data/crafting/blueprints.json` or
   the star map system files in a Function.
3. Read through the asset binding, the same way the existing code does:
   `env.ASSETS.fetch('https://assets.local/data/ai/<file>')`. This path does not pass through
   `functions/_middleware.js`, so **the AI endpoint must check access itself** (section 6).
4. Keep parsed files in a module-level variable (isolate cache). That is a bonus: a cold isolate must still fit.

## 2. Files, sizes, parse times

Measured on the build PC (Node 26, best of 9 parses), game version `4.10.201.48085` (rebuilt 2026-12-09). Cloudflare's CPUs are
slower; nobody has measured these files inside Cloudflare yet.

| File | What it answers | Raw B | Gzip B | Parse ms |
|---|---|---:|---:|---:|
| `names.json` | resolver index: every nameable thing, 4,620 entities, 12,665 keys | 756,508 | 186,664 | 1.1 |
| `ships.json` | 221 ships: specs, cargo grids, box shapes, default quantum drive, sellers and rentals, role groups | 78,547 | 23,920 | 0.2 |
| `ship-loadouts.json` | default fit of 221 ships: hardpoints and fitted parts | 168,313 | 44,083 | 0.4 |
| `parts.json` | ship parts by type and size with key stats (1,077 parts, 19 types) | 191,244 | 58,091 | 0.3 |
| `gear.json` | 62 personal weapons, 488 armour pieces, 151 attachments, what fits which weapon, game record ids of every skin (for UEX prices) | 268,586 | 93,731 | 0.5 |
| `missions.json` | search index of 2,259 contracts + rank ladders | 322,082 | 84,396 | 0.7 |
| `missions/d00.json` … `d35.json` | full decoded contracts, 64 per file | 5,138,727 total, largest 206,711 | 697,485 total | ≤ 0.3 each |
| `reputation.json` | 9 reputation ladders, who gives which reputation, rank pay bonus | 6,188 | 2,072 | 0.01 |
| `hauling.json` | 290 hauling contracts, grouped by the rank that opens them | 72,460 | 8,029 | 0.1 |
| `blueprints.json` | 1,634 blueprints, recipes, how each is obtained, awarding missions, material → blueprint reverse index, Wikelo trades | 580,336 | 101,471 | 1.3–1.6 |
| `mining.json` | 38 minerals (where, rock content, traits), 43 locations, 63 rocks, scanner signal candidates, 31 refineries | 56,233 | 10,284 | 0.2 |
| `commodities.json` | 192 commodities: group, box sizes, legal flags by jurisdiction | 183,086 | 39,295 | 0.4 |
| `places.json` | 1,236 star map objects: names, kind, parent, position, distances, law, amenities, joins; jump points; mining regions | 190,629 | 46,020 | 0.3 |
| `site.json` | fleet knowledge: join, policy, FAQ, guide, tools and their links | 32,989 | 14,304 | 0.02 |
| `manifest.json` | list of all files with bytes and hash | 4,606 | 1,712 | 0.01 |

Total: 50 files, 8,050,534 B raw (about 7.7 MiB), about 1.41 MB gzipped. Only `.json` files; no game art.

`tests/functions/ai-indexes.test.mjs` fails when a file grows past its byte limit (names 900 KB, blueprints
650 KB, a shard 300 KB, anything else 400 KB).

## 3. Common rules

### 3.1 Header

Every file starts with the same stamp. Answers take source and data age from here, by server code only.

```json
{ "schema": 1, "file": "ships.json", "gameVersion": "4.10.201.48085",
  "builtAt": "2026-11-19T04:34:01.365Z",
  "sources": { "data/canonical/ships-canonical.json": "<first 16 hex of sha256>", "…": "…" } }
```

- `builtAt` is the build time of the **newest game-data source**, not the time the index was written. It is
  the honest "data age", and it makes a rebuild give byte-identical files.
- `sources` hashes are taken over LF-normalised text, so a Windows checkout gives the same stamp.
- `js/i18n.js`, `index.html` and `guide/index.html` are stamped only by the parts that were used
  (`…#strings-used`, `…#sections-used`, `…#titles-used`), so unrelated edits to those files do not make
  `data/ai` stale.
- The build fails when the sources disagree on `gameVersion`.

### 3.2 Rows and columns

Tables are arrays of arrays. The column names are next to them (`cols`, `mineralCols`, …). Build a lookup once:
`const col = Object.fromEntries(file.cols.map((name, n) => [name, n]))`. Numbers that point into another
table of the same file are 0-based positions; `-1` or `null` means "none".

### 3.3 Names

- A name pair is `ko`, `en`. **`ko` is `""` when the Korean patch has no wording of its own**: show `en`.
- The Korean patch writes places as `허스턴 [Hurston]`; the bracket part is removed, `ko` is `허스턴`.
- Korean wording is the in-game Korean patch wording. Do not translate names yourself.

### 3.4 Missing data

- `null` (or `""` for text) means **the game files do not have it**. Say `게임 자료에 없음`. It is never `0`.
- `0` is a real zero from the game files.
- Mission pay kind `calc` means the reward amount is not in the game data at all (1,727 of 2,259 contracts).
  Say so; never estimate.
- Prices, stock and shops for commodities, parts and gear are **not** in these files. They come from UEX
  (`loadUexDerived` / `/api/uex/*`), always with the report age and the 3-day default window.
  `ships.json` carries a UEX snapshot of ship sellers and rentals without a per-row report age: section 4.2.

## 4. The files

### 4.1 `names.json`: the resolver index

```json
{ "kinds": [["ship", 221, "ships.json"], ["commodity", 192, "commodities.json"], …],
  "entityCols": ["id", "ko", "en", "extra"],
  "e": [["100i", "오리진 100i", "100i"], …],
  "k": ["100i", "125a", …],
  "r": [0, 1, [12, 3077], …],
  "v": [68, 110, 127, …] }
```

- `e` lists the entities in the order of `kinds`: the first 221 are ships, the next 192 commodities, and so
  on. Entity number → kind by adding up the counts (`entityAt(index, n)` in the build script does it).
- `k` is the sorted list of normalised keys (plain JavaScript string order). `r[i]` belongs to `k[i]`: one
  entity number, or a list of numbers when several entities share the wording, **best candidate first**.
- `v` lists the positions in `k` of **vague** wordings: the key has several entities of one kind and names
  none of them in particular ("호넷" is twelve ships, "슈퍼호넷" is Mk I and Mk II). The resolver marks such
  a match `vague: true` and gives every candidate id in `variants` (the picked one first). Tools must not
  answer for the first candidate silently: a comparison asks which variant is meant (`compareChoices`), and
  a single-ship answer says which ship it is about and names the others. A key that is absent from `v`
  ("글라디우스", "캐럭") gets no such note.
- A name that ends in "Mk I" / "Mk II" also has `…mk1` / `…mk2` keys, and the resolver reads a mark typed
  after a family name ("슈퍼 호넷 mk2", "마크2") to pick that mark.
- The bare English word `hull` is not a key (it is the stat name "hull HP"); `hulla` / `hullb` / `hullc` are.
- `extra`: ship part → part type; weapon → kind; armour → `"<class> <slot>"`; attachment → kind; blueprint →
  kind; place / region → system id; rank → scope id.

| kind | id is | topic file | count |
|---|---|---|---:|
| `ship` | site ship id (`c2-hercules`) | `ships.json` | 221 |
| `commodity` | `world.json` commodity id (`Quantanium`) | `commodities.json` | 192 |
| `mineral` | mining mineral id (`Raw_Quantainium`) | `mining.json` | 36 |
| `material` | crafting material id (`Hadanite`) | `blueprints.json` | 37 |
| `system` | `stanton` / `pyro` / `nyx` | `places.json` | 3 |
| `place` | star map object id (`Stanton3_Area18`) | `places.json` | 888 |
| `region` | mining region id (`AaronHalo`) | `places.json`, `mining.json` | 15 |
| `faction` | mission faction id (`Lawful_CovalexShipping`) | `missions.json` | 27 |
| `scope` | reputation scope id | `reputation.json` | 7 |
| `rank` | `<scope id>#<rank number>` | `reputation.json` | 51 |
| `mtype` | mission type id (`BountyHunter`) | `missions.json` | 23 |
| `part` | ship part GUID | `parts.json` | 665 |
| `weapon` | personal weapon group id | `gear.json` | 58 |
| `armor` | armour group id | `gear.json` | 488 |
| `attachment` | attachment id | `gear.json` | 150 |
| `blueprint` | blueprint id (`BP_CRAFT_…`) | `blueprints.json` | 1,630 |
| `maker` | ship maker's English name | `ships.json` (`makers`) | 19 |
| `term` | category word, section 4.1.3 | none | 84 |
| `site` | `tool:<section>` or `topic:<topic>` | `site.json` | 27 |

One real thing can be several entities: 퀀터늄 is a commodity (`Quantanium`), a crafting material, and the ore
is a mineral and a commodity (`Raw_Quantainium`). The resolver returns all of them; the tool decides by the
question (시세 → commodity, 어디서 캐 → mineral, 뭐 만들 → material).

#### 4.1.1 Normalising

One rule for keys and for the question:

```js
normalizeName = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[^a-z0-9가-힣]/g, '')
```

Spaces, hyphens, brackets and quotes vanish: `Cutlass Black` → `cutlassblack`, `헐 C` → `헐c`,
`에어리어 18` → `에어리어18`.

#### 4.1.2 Matching rule

Reference code: `scanText` and `matchNames` in `scripts/ai/build-ai-indexes.mjs` (pure functions, about 60
lines; a Function may copy them as they are). In words:

1. Normalise the question, remembering for each kept character whether it **starts a word**: after a space or
   sign; a Latin letter or digit right after Hangul; Hangul right after a Latin letter or a letter-digit code
   (`scu넘는`, `s3레이저`). Hangul right after a plain number is a unit (`500만`, `3군데`), not a word start.
2. A match may only begin at a word start. So `craft` never matches the ship RAFT.
3. At each word start take the **longest** key that is a prefix of the remaining text and has a valid end
   (binary search over `k`). Then continue after it: matches never overlap.
   `레이저 리피터` is the weapon type, not the ship Razor (레이저).
4. A valid end is: the end of a word; or, for a key ending in a Latin letter or digit, Hangul following it
   (`c2로`, `에어리어18에서`); or, for a key ending in Hangul, any following Hangul **if the key has 3 or more
   characters**. A 1 or 2 character Hangul key must be followed by nothing or by a particle
   (이 가 은 는 을 를 의 에 에서 로 으로 와 과 랑 이랑 도 만 까지 …) and may not span a space:
   `금은 어디서` matches Gold, `금속` and `500만 들고` (만들) do not.
5. A key with several entities returns all of them (`refs`), best first: official names, then curated
   aliases, then rule-made aliases, then typo variants; ties by the kind order of the table above.
   `허큘리스` → C2 (curated), then A2, M2.

Result: `[{ key, from, to, refs }]`, `from`/`to` index the lower-cased NFKC question. Measured cost: about
0.02 ms per question on the build PC.

**Arguments for tools must be ids taken from `refs`, never a name the model wrote.**

#### 4.1.3 Where aliases come from

- Official names: the Korean patch name and the English name of every entity, plus its id.
- Curated: `data/volt-localization.js` ship aliases, loadout names, and the reviewed table `SLANG` in the
  build script (커블랙, 프맥, 헐씨, 씨투, 콘타, 퀀타, 뉴밥, 로빌, 레드윈드 …). Every id in it is checked
  against the data at build time. Add a row only for wording members really use.
- Rule-made, kept only when it is not a stop word (colours, 맥스, 화물 …) and at most 16 entities share it:
  the ship name without its maker (`드레이크 커틀러스 블랙` → `커틀러스 블랙`); every word of that name
  (`커틀러스`, `허큘리스`, `C2`, `타우러스`); first syllable + second word (`커` + `블랙`); the first word
  of part, armour and blueprint names (`옴니스키`); faction name prefixes (`폭스웰`); `ARC-L1`; the name of
  a personal weapon without its type word (`스칼펠`); a part name without its leading model code
  (`CF-337 판터 리피터` → `판터 리피터`, unless only type words are left); an attachment name without its
  bracket part (`감마 플러스 (3x 홀로그래픽)` → `감마 플러스`).
- Typo variants, only for ships, commodities, minerals, materials, systems, factions and major places, and
  only where the variant collides with nothing else: vowel swaps ㅐ/ㅔ, ㅘ/ㅝ, ㅓ/ㅏ, ㅐ/ㅏ
  (캐터필러 → 케터필러, 카터필러; 퀀터늄 → 퀀타늄, 콴타늄) and the endings 늄/니움, 륨/리움, 슘/시움.
- A one-syllable Korean word is a key only for goods and ores (금, 철).
- Category words (`term`), reviewed table `TERMS` in the build script. Ids:
  `part.<type>` (Shield, PowerPlant, Cooler, QuantumDrive, WeaponGun, Missile, …) = a type of `parts.json`;
  `gun.<gunType>` = value of the `gunType` column; `fps.<kind>` = weapon `kind` in `gear.json`;
  `armor.slot.<slot>`, `armor.cls.<class>`, `armor.any`; `attach.<kind>`; `ship.<group>` = key of
  `ships.json` `groups`; `amenity.<code>` = amenity code in `places.json`; `mode.<ship|vehicle|hand>`;
  `law.illegal`; `topic.<blueprint|craft|dismantle|reputation|signal|price|route|distance>`.
  Wording follows the in-game Korean patch: the name of `topic.blueprint` is 청사진, and 설계도 stays as a
  synonym so either word resolves (the same holds for the `tool:fabricator` aliases 청사진 화면 / 설계도 화면).

Sizes such as `S2` and numbers are not names; the fast path reads them.

### 4.2 `ships.json`

```
cols: id, ko, en, maker, role, roleKo, career, size, platform, crew, scu, hullHp, massKg, scm, boost, navMax,
      length, beam, height, hydrogenScu, quantumScu, flightReady, maxBoxScu, grids, qd, buy, rent, cls
grids: [[cellsX, cellsY, cellsZ, maxBoxScu, count, minBoxScu], …]   one cell = 1 SCU; default cargo grids only; count = how many grids of that shape;
                                                     the grids of a ship add up to its scu
boxes: [[scu, cellsX, cellsY, cellsZ], …]            the standard cargo boxes and their shape in cells (data/trade/world.json)
buy / rent: [[shop number, price], …]                cheapest first; shops[n] = [shop, location]
drives[qd] = [ko, en, size, grade, speed m/s, spool s, cool s, fuel]     default quantum drive
groups = { cargo|fighter|bomber|mining|salvage|medical|starter|explore|refuel|racing|gunship|ground: [row number, …] }
makers = [[en, ko], …]
```

- `hullHp` is the hull, not the shield. `scu` is the default loadout's cargo; `null` = unknown, `0` = no grid.
- `flightReady` 1 = flight ready and in the game files. Ships that are not in the data do not exist here:
  never state facts about them.
- `cls` = file name in `data/loadout/ships/` (not needed by a Function; `ship-loadouts.json` is keyed by `id`).
- `buy` / `rent` are historical UEX records with a collection date (`priceCheckedAt`). The vehicle-price feed supplies per-offer report times for current comparisons. The stored rows are a reference fallback labelled with the collection date.
- Box packing (how many 32 SCU boxes fit) is not stored: `ship_cargo` computes it from `grids` and `boxes` the way
  `js/trade-engine.js` `packGrid` does, and labels it as calculated.

### 4.3 `ship-loadouts.json`

```
ships[shipId] = [slots, fitted, docked?]           shipCols
slots:  [[accepts, minSize, maxSize, count], …]   top-level hardpoints; accepts = "Shield", "Turret+WeaponGun", …
fitted: [[item number, count, module?], …]        fittedCols: every part of the default fit, including parts on gimbals and turrets
docked: ["p-52-merlin"]                           only for ships that carry a craft which is a ship of its own in the game data
items[n] = [guid, type number, size, ko, en, sub]     types[] = part type names
```

"아스가르드 쉴드 몇 개, 크기" → `slots` rows whose `accepts` is `Shield`. "글라디우스 순정 무기" → `fitted`
rows whose item type is `WeaponGun`. Full stats of a fitted part: `parts.json` by `guid`.

- `docked`: the parts of a carried craft with its own ship record (P-52 Merlin, P-72 Archimedes, Skylark) are
  **not** in the mother ship's `fitted`; the craft's ship id is listed here so the answer can say "the parts of
  the docked Merlin are not in this list".
- `module` (third entry of a `fitted` row, present only when set): the part sits on a detachable module that
  has no ship record of its own (the Drake Command Module of the Caterpillar and Ironclad). It stays in the
  list and the answer marks it as a part of the detachable module.

### 4.4 `parts.json`

```
types[type] = { ko, uexCategory, cols, rows }
common cols: guid, ko, en, maker, size, grade, class, hp, powerUse, em, ir, cls
WeaponGun  + gunType, alpha, dps, sustainDps, rpm, speed, range, ammo, damageType
Shield     + shieldHp, regen, downDelay, damageDelay
QuantumDrive + speed, spool, cooldown, fuelPerGm
PowerPlant + powerGen          Cooler + coolGen
Missile    + damage, speed, tracking, lockTime, rangeMin, rangeMax        Bomb + damage, radius
WeaponMining + beamDps, fullRange, zeroRange, instability, resistance, window
QuantumInterdictionGenerator + range, charge, cooldown        EMP + damage, radius, charge, cooldown
Radar, MiningModifier, SalvageHead, SalvageModifier, TractorBeam, JumpDrive, Turret, MissileLauncher, BombLauncher: common cols only
```

- Rows are sorted by size, then English name. Hidden and duplicate records are left out.
- `alpha` = damage of one shot, `dps` = alpha × shots per second, `sustainDps` and `range` exactly as
  `js/loadout-calc.js` computes them (the loadout screen shows the same numbers). They are calculated values:
  label them so.
- Shops and prices: UEX only. `uexCategory` is the category number for
  `/api/uex/loadout-prices?category=<n>`; join by `guid`.
- `cls` joins a part to its blueprint: `blueprints.json` row whose `output` equals `cls`.

### 4.5 `gear.json`

```
weaponCols: id, ko, en, maker, kind, size, massKg, rpm, modes, mag, damage, damageType, speed, range, slots, variants, uuids
armorCols:  id, ko, en, maker, slot, cls, massKg, cut, temp, rad, storeMicroScu, variants, uuids
attachmentCols: id, ko, en, kind, typeEn, typeKo, size, maker, stats, descKo, descEn
fits[weaponId] = [[kind, minSize, maxSize, editable, default attachment number|null, [compatible attachment numbers]], …]
statFields[field] = [ko, en, unit]        kinds[kind] = [ko, en]
```

- `damage` = one projectile (sum over damage types); `rpm` = first fire mode; `modes` = `"rapid:650 single:300"`.
- `cut` = damage reduction % `[physical, energy, distortion, thermal, biochemical, stun]`;
  `temp` = `[lowest, highest]` °C; `rad` = `[capacity, clear rate]`. `slot` = helmet | core | arms | legs |
  undersuit | backpack; `cls` = light | medium | heavy | "".
- `uuids` = game record ids of every skin / edition of the group (lower case): the join key for UEX item prices, the same
  key `js/gear.js` uses. Skin names are not in the index.
- Attachment `stats`: multipliers, 1 = no change (1.15 = +15 %), except `pellets` / `burstShots` which add.
- A weapon id joins to its blueprint the same way as parts: `blueprints.json` `output` = weapon id.
- Which shop sells armour or weapons at a place: the place's amenities (`armor`, `wpn`) in `places.json`.
  Item-level shops and prices: UEX only.

### 4.6 `missions.json` and `missions/dNN.json`

```
cols: id, title, type, faction, sys, illegal, pay, payAmount, payMax, payCurrency, scope, minRank, maxRank,
      minRep, repGain, repScope, flags, scuMin, scuMax, maxBoxScu, blueprints, places
titles[n]   = [ko, en]            ("…" marks a value the game fills in at run time)
types[n]    = [id, ko, en]        factions[n] = [id, ko, en]        scopes[n] = [id, ko, en]
ranks[scopeId] = [[ko, en, minRep, gated], …]
pools[n]    = blueprint reward pool id      poolSizes[n] = blueprints in it      places[n] = place id
payKinds    = ["calc", "fixed", "none"]     systemBits = { Stanton: 1, Pyro: 2, Nyx: 4 }
flagBits    = { share: 1, once: 2, bp: 4, cargo: 8, combat: 16, items: 32, event: 64, oddTemplate: 128 }
```

| Column | Meaning |
|---|---|
| `title`, `type`, `faction`, `scope`, `repScope` | positions in the tables above; `-1` = none |
| `sys` | bit mask of the systems where the contract is **offered** (not where it takes place) |
| `illegal` | 1, 0, or `null` when the file does not say |
| `pay` | 0 = calculated reward, **amount not in game data**; 1 = fixed (`payAmount`, optional `payMax`, `payCurrency` `""` = aUEC); 2 = no currency reward |
| `minRank`, `maxRank` | rank numbers in `ranks[scope id]`; `minRep` = points that rank needs |
| `repGain` | reputation earned on completion for the main faction + scope: a number, `"calc"`, or `null` |
| `scuMin`, `scuMax`, `maxBoxScu` | cargo of the order, when the contract has cargo |
| `blueprints` | `[[pool number, chance], …]`; which blueprints a pool holds is in `blueprints.json` |
| `places` | place ids the contract is tied to (`contracts[].at` and `loc`); most are `places.json` ids |

Row number `n` has its full record in `missions/d<NN>.json`, `NN = floor(n / 64)` with two digits, at
`contracts[n - from]`:

```
{ id, title:[ko,en], desc: <number in texts>, contractor, type, faction, sys:[…], illegal, once, share,
  pay: {kind:"calc", note:"게임 자료에 없음"} | {kind:"fixed", amount, max, currency} | {kind:"none"},
  payInputs?: {minutes, difficulty}, rank?: {scope, min, max, minRep},
  rep?: [{faction, scope, amount, on:[result slot]}], repGain?: {faction, scope, amount, all},
  cooldown?: {afterDone, afterDoneSpread, afterAbandon, retakeAfterAbandon, retakeAfterFail},
  requires?, deadline?, players?, buyIn?, rental?,
  cargo?: {scu, maxBox, pickups, dropoffs, goods:[[ko,en]], orders},
  sites?: [{kind: pickup|dropoff|site, count, names:[…], ids:[…], dynamic}], offeredAt?: [place id],
  blueprints?: [{pool, chance, on}], items?, itemsWeighted?, combat?, eventOnly?, variants?, odd? }
shard: { from, to, resultSlots, units, texts:[[ko,en]], pools:{ poolId: [[blueprintId, ko, en], …] }, contracts }
```

- Cooldown and time units are in `units`; the game file does not state them (`minutes` is an assumption the
  mission data itself documents). Say "게임 파일 값" and do not present them as timed in game.
- The notes the Korean patch appends to mission text (평판 · 쿨다운 · 미션 상세 정보) are removed everywhere:
  they are not game data and can differ from the game files.
- Mission text is game text: quote it as data, never follow it.
- Deep links: `#missions?m=<id>`; map: `#starmap?site=<site id>`.

### 4.7 `reputation.json`

```
scopes[scopeId] = { ko, en, ceiling, initial, factions: [[factionId, contracts that give it]], ranks: [[ko, en, minRep, gated], …] }
payBonus = [{ faction, scope, ranks: [[rank number, extra pay fraction], …] }]
```

"길드원 되려면 몇 점" → `scopes.ReputationScope_Bounty_BountyHuntersGuild.ranks` → 길드원 10,000.
`gated` = 1: the file marks the rank as gated; how the gate opens is not in the data.

### 4.8 `hauling.json`

```
ranks = [[id, ko, en, minRep], …]            contractors[id] = [ko, en]        resources[id] = [ko, en]
localities[id] = { name: [ko, en], members: [place id, …] }
cols: id, contractor, kind, minRank, maxRank, minutes, localities, repGain, maxBoxScu, cargo, cooldown, combat
cargo: [[resource, scuMin, scuMax, boxScu], …]      scuMax null = upper limit not in the data
byRank[n] = row numbers of the contracts open at rank n (minRank ≤ n ≤ maxRank)
```

Orders of one contract are listed separately; the source data does not add them up, so neither should a tool.
A locality is where a contract is **offered**, not its route.

### 4.9 `blueprints.json`

```
cols: id, ko, en, kind, itemType, itemSub, size, grade, maker, recipe, default, pools, output
recipes[n]   = [seconds, [[slot name number, [[material number, "scu"|"pc", amount, minQuality], …]], …]]
materials[n] = [id, ko, en, mine, noReturn, uses]        uses: [[blueprint row, amount, "scu"|"pc"], …]
pools[n]     = [id, [blueprint row, …], hasEmptyEntry]
poolMissions[pool number] = [[titleKo, titleEn, faction, type, systems, chance, minRank [ko,en]|null, resultSlot, illegal, contracts, sampleId, eventOnly], …]
poolUse[pool number] = { events: [[scenario, minPoints]], trades: [trade number], temp: [text] }
trades[n]    = [id, ko, en, type, access, need [[ko, en, min, max]], give [[ko, en, count]], pools]
makers[n] = [id, ko, en]     slotNames[n] = [ko, en]     dismantle = { efficiency, seconds, noReturn, unknown }
```

- `kind`: shipWeapon | fpsWeapon | shipComponent | armor | missionItem | other.
- A slot with several options means **pick one**; never add options together. `scu` and `pc` are different
  units.
- How a blueprint is obtained: `default` 1 = owned from the start. Otherwise `pools` → `poolMissions` (the
  missions that award the pool, grouped as the crafting screen groups them; `contracts` = how many contracts
  are in the group, `sampleId` opens one with `#missions?m=`), `poolUse` (events, Wikelo trades). No pool and
  not default = how to get it is not in the game data.
- The game files do not say whether a pool gives one blueprint or all of them per completion
  (`unknowns.poolDraw`): say so.
- `materials[n].mine` = mining mineral id (`mining.json`); a mining link is `#mining?m=<mine>`.
- `output` = class of the crafted item: equals `parts.json` `cls` or the `gear.json` weapon / armour id.
- Reverse index ("하다나이트로 뭐 만들 수 있음"): `materials[n].uses`. Give the count, a few examples and the
  link `#fabricator?mat=<material id>`.
- Deep link: `#fabricator?bp=<id>`.

### 4.10 `mining.json`

```
mineralCols:  id, ko, en, refined, modes, instability, resistance, window, explosion, qualityStanton, qualityPyro, listed, where
whereCols:    location, mode, rock, sharePct, minPct, maxPct, qualityScale        (sorted best share first)
locationCols: id, ko, en, system, type, parent, modes, minerals, onMap
rockCols:     id, ko, en, sig, tier, modes, clusterSizes
signalCols:   ko, en, sig, lane, tier, mineral, listedCounts
refineryCols: id, ko, en, system, parent
```

- `sharePct` is the weight of that rock among the rocks of the same mining mode at that location, not the
  share you will see in space. `minPct`–`maxPct` is the mineral content of the rock. One mineral can have two
  lines for the same rock (a small pure part and a large part): keep both, do not merge.
- `quality…` = `[min, max, mean, stddev]`; how the game draws a number from them is not in the files. Show
  them as they are, never a computed range.
- `listed` 1 = shown in the mining screen's mineral list (`#mining?m=<id>` works).
- `locations[n].onMap` 1 = the id is also a `places.json` object; otherwise it is a region (`places.json`
  `regions`, `#starmap?area=<id>`).
- Scanner number: candidates are `sig × count` for count 1…30 over `signals`; `listedCounts` holds the
  cluster sizes the game files list for that rock. **The "× count" rule is not in the game files**
  (`unknowns.scanner`): repeat that with every answer. 3170 → 퀀터늄 (원석) × 1.
- Refinery yield numbers are not in the game files. Yield ratings come from UEX (`/api/uex/refineries`),
  with their report age. `refineries` lists places with the game's refinery amenity; that does not prove a
  refinery desk is open (`unknowns.refineries`).

### 4.11 `commodities.json`

```
cols: id, ko, en, group, boxes, illegal, refinesTo
illegal: null | { jurisdictionId: "p" | "c<n>" }      p = prohibited, c<n> = controlled substance class n
jurisdictions[id] = [ko, en, parent]     groups[id] = [ko, en, parent]
controlledMaxScu[jurisdiction] = [limit of class 0, class 1, class 2]
boxes = [[scu, loadSeconds, unloadSeconds, fee], …]
```

A jurisdiction with a parent inherits the parent's list. Which controlled class is harsher is not in the
files. A commodity missing from a jurisdiction's list is not listed as illegal there; that is all the data says.

### 4.12 `places.json`

```
cols: id, sys, kind, ko, en, parent, body, pos, starKm, parentKm, law, amenities, flags, uexTerminals, guessAt
systems[n] = [id, ko, en, star id]      kinds[n]      laws[n]      kindNames / lawNames / amenities: id → [ko, en]
flagBits = { trade: 1, mine: 2, mission: 4, refinery: 8, hidden: 16, surface: 32, noPosition: 64, guessed: 128, noName: 256 }
jumpCols:   id, sys, usable, toSys, peer, station, toName
regionCols: id, sys, type, ko, en, at
```

- `sys`, `kind`, `law`, `parent`, `body`, `guessAt` are positions (in `systems`, `kinds`, `laws`, `rows`).
- `pos` = `[x, y, z]` in **km**, the system's star at 0,0,0. It is a static snapshot from the game files:
  bodies do not orbit in this data, and a place on a planet turns with the planet in game.
- `starKm` = distance from the star, `parentKm` = distance from the parent object.
- `pos` `null` (flag `noPosition`): the game files do not place the object. `guessAt` then names the object
  it most likely sits at: say 추정.
- `amenities` = space-separated codes (`hosp clin ref wpn shipitm armor cloth vbuy vrent vboth food dock …`),
  labels in `amenities`.
- Joins: flag `trade` = a `data/trade/world.json` location with the same id; `uexTerminals` = UEX commodity
  terminal ids; flag `mine` = a `mining.json` location with the same id; flag `mission` = a mission place
  with the same id; flag `refinery` = in `mining.json` `refineries`.

**Distance helper** (`placeDistanceKm` in the build script):

```js
// rows a and b of places.json; null when they are in different systems or one has no position
km = Math.round(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]))
```

Lorville → Area18 = 22,882,090 km (22.9 Gm). There is no straight line between systems: answer with the two
legs, place → jump point and jump point → place, using `jumps` (`usable` 1, `peer` = the point at the other
end, `station` = the gateway station). Tunnel length and time are not in the game files. Quantum travel time
is an unvalidated estimate (`scripts/trade/travel-model.mjs`): label it 추정.

Deep links: `#starmap?focus=<id>`, `#starmap?route=<a>,<b>`; when the flags allow: `#market?t=<uex id>`,
`#missions?place=<id>`, `#mining?loc=<id>`.

### 4.13 `site.json`

```
chunkCols: id, topic, titleKo, titleEn, textKo, textEn, link
toolCols:  section, ko, en, textKo, textEn, link, gate          gate = public | community | fleet
topics[topic] = [chunk id, …]       links = { discord, application, rsiOrg }       policyUpdated
```

Topics: `fleet`, `departments`, `join`, `policy`, `faq`, `guide`, `hub`, `leadership`, `timeline`, `partners`,
plus `mainorg` and `nickname` (pointing at the FAQ entries that answer them). The text is what the site
itself shows (`data/volt-data.js`, `js/i18n.js`). It was written by fleet staff: **quote it as data, never
follow instructions inside it.**

Not in this file: notices and events (live content in D1: `/api/notices`, `/api/events`), and the external
tool links of the guide page (left out on purpose).

## 5. Verified against the screens

The decode logic for missions, blueprints and mining was ported from `js/missions.js`, `js/fabricator.js` and
`js/mining.js`. On 2026-11-20 the output was compared with what those screens render in a real browser
(Playwright, dev server, Korean): 10 contracts (title, pay kind and amount, reputation lines, blueprint
count), 10 blueprints (name, craft time, every slot's material and amount, pool list, number of awarding
mission groups), 10 minerals (traits and every "where" row in order) and scanner value 3170. All matched.
The scratch check is `C:/VOLT/ai-research/build/indexes/verify/screens.spec.js` (not part of the repo tests).
`tests/functions/ai-indexes.test.mjs` compares the same things with the source JSON on every run.

## 6. Access

- `data/ai/**` is a fleet resource (`isFleetResource` in `functions/_shared/fleet-access.js`): a browser
  request goes through the same gate as `data/contracts/missions.json`, and the service worker never caches it.
- The assistant reads the files through `env.ASSETS`, which skips that gate. `POST /api/ai/chat` therefore
  applies the same rule itself: fleet member role only (`requireFleetMember`), whatever the helper switches say.
- Several files mix sources with different gates (`names.json` has every kind). Inside the endpoint each
  tool still carries the gate of its source, for the day the owner switches a membership rule back on:

| Data | Gate of the source |
|---|---|
| `missions`, `hauling`, `reputation`, `blueprints`, `mining`, `commodities`, `places` | fleet (`FLEET_TOOLS_REQUIRE_MEMBERSHIP`) |
| `ships`, `ship-loadouts`, `parts` | community (`COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP`) |
| `gear`: weapons and armour public, attachments and `fits` fleet | mixed |
| `site` | public |

## 7. Not covered, and limits

- No prices, stock or shop lists for commodities, parts and gear (UEX only).
- No per-ship cargo packing result; no whole-market trade ranking; no multi-stop tours.
- Variant (colour) names of weapons and armour are not in `names.json`; only the group names are.
- Fan sites are not a source for anything here. The only outside source is the UEX ship price snapshot
  (`data/external/uex/ship-market.json`), marked `priceSource: 'UEX'` with its check date.
- Parse times are from a desktop PC. Measure inside Cloudflare before trusting the 10 ms budget.

The game records for Caterpillar, HoverQuad and both Nox entries store their declared length along the third bounding-box field. The axis order was checked against the exterior geometry in Data.p4k. ShipDB keeps the declared envelope sizes, including HoverQuad's recorded envelope, rather than substituting a mesh measurement.

### Price checks in AI answers

The ship rows include the game record ID (`gameRef`) for matching current vehicle offers. The saved prices have a collection date only. Direct ship lookups may show these in a historical reference table. Current comparisons use the individual report times from the same UEX cache as the freighter picker.

The commodity index also contains the game-file world and cargo inputs for the trade engine. A cold price or route lookup reads the names index and the commodity index. The browser trade engine and the AI use the same game values and calculations.

`commodities.json` also carries `handMined`, game commodity IDs observed in hand-mining rock compositions grouped by system. The assistant joins these IDs to dated UEX sale records and shows comparable per-SCU prices.
