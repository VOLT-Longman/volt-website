# 전리품 획득처 (Loot sources) — data and rules

`data/loot/index.json` is built by `scripts/loot/build-loot-index.mjs` from the installed game files only
(`Data.p4k` → `Game2.dcb`, English `global.ini`, plus the Korean patch `global.ini`). No community site, no UEX.
The screen part lives in `js/obtain.js` (blocks marked `wave2a:loot`).

```
node scripts/loot/build-loot-index.mjs \
  --p4k "C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/Data.p4k" \
  --ko-ini "C:/Program Files/Roberts Space Industries/StarCitizen/LIVE/data/Localization/korean_(south_korea)/global.ini" \
  [--report <file outside the repo>] [--check]
```

It is the step `loot` of `npm run gamedata:refresh`, so a new build rebuilds it with the other data. Always build the committed file with
`--p4k`: with `--cache-dir` the faction loot of the Nyx I sites is missing (see "Sites" below). `--report` writes counts and the list of
sources that came out empty.

After a new build, look at three things: the console line that lists preset names without a family rule (new names go into `FAMILIES`), the
number of empty sources, and `tests/functions/loot-index.test.mjs` (same build as the other data, at least 85 % of the items with a rarity
grade, six sample items). The script stops when the game uses a filter type it does not know.

## What the file says, and what it does not

- For each item (by game id): the **families** of places it can come out of (about 25 hand-written families such as 동굴,
  물류 센터, 지상 전초기지, 적대 NPC 소지품) and, per family, whether it is in a container, placed loose, or found on an NPC body.
- The item's **loot rarity tag** from the game data (커먼 · 언커먼 · 레어 · 에픽 · 전설; names from the Korean patch `mineabletype_rarity_*`).
- **No drop chance, never a percentage.** The game data holds only relative weights; how many times a container draws, and how empty
  slots are handled, are not in the files.
- **Exact sites are mostly unknown.** 86 of the 142 place presets are not named in any place file (all 10,698 `.socpak` files searched,
  build 5.0.205). They are counted all the same, because the files do not say whether the game reaches them another way or not at all; for
  example 분쟁 구역 rests mostly on `V3SlotPreset_ContestedZones`. A planet or moon name is only attached when the planet's own place file
  (`ObjectContainers/PU/system/<system>/<body>.socpak`) names the preset `HPP_<body>` directly. Those planet presets carry no loot items
  (4.10.201 and 5.0.205), so **no item has a planet name** yet.
- NPC loot is what a downed NPC or body adds when searched (`LootGenerationComponentParams`). Equipment the NPC wears is not included.

## Loot themes and sites (since 5.0)

Build 5.0 moved nearly all rarity, event and faction conditions from the slots into **loot themes** (`LootThemeRecord`: `poolFilters` plus
`secondaryChoices`). A reader that does not know them lets everything through and finds a grade on only 53 of 4,616 items. Themes are
attached in four places, and all of them apply to a slot together:

- the preset (`multiConfig.lootThemes`) and a config inside it (`subConfig.lootThemes`): for every slot inside;
- the slot or the NPC itself (`lootConstraints.themes`), next to the older `poolFilter` and `secondaryChoices`, which are applied after them;
- **Sites:** on Nyx I one preset (`V3SlotPreset_Loot_Generic_HCD`) is placed 1,228 times, and the place file `nyx1.socpak` gives each of
  those sites a faction (`HierarchicalContextualDataPresetRecord.Faction_HCD_*`, nine in use) whose theme adds that faction's items. The
  script reads these pairs and counts the preset once per faction, as 닉스 성계 지역. The page does not say which faction's site it is.

## Rules that are interpretations (re-checked 2026-12-25, build 5.0.205)

The probe (`C:\VOLT\fix-1203\loot-probe`) had 338 crate sources that selected nothing. Re-checked:

1. **Tags are a tree** (`TagDatabase`, each `Tag` lists its `children`). An item tagged `Rifle` also counts as having every tag above it
   (for example `FPS`). Without this, older `LootTable` archetypes that select by a parent tag (`FPS`, `Type`, `Sustenance`) select nothing.
   This was the main cause of the empty sources. In 5.0.205 7 of 19,061 sources are empty: `ContrabandPico` asks for magazines tagged
   `Uncommon`, `..._Legendary_Orbageddon` for Antium armour tagged `Legendary`, and five old contested-zone and asteroid-base slots for
   guns tagged `AI/Faction/ContestedZone`, a tag 5.0 took off those guns. No item in this build carries those tag pairs.
2. **Pool filter sequence modes.** `Cumulative` narrows (and), `Additive` adds back from the starting pool (or), also when a sequence sits
   inside another one. The probe treated both as "and", which removed everything except event items in presets such as ASD, DC and SOO.
3. **Secondary choice layers** (faction, rarity, manufacturer): an item must match one choice in every layer to come out of that container.
   Layers with a catch-all choice ("Anything else") do not remove anything.
4. Items are drawn by tag only from the pool tagged `CanGenerateAsLoot` (4,330 items in 5.0.205). Items listed by class name are taken as listed.
5. A preset that is only used inside another preset is counted under the outer preset, not twice.
6. **Several themes on one slot** are applied in the order of `LootGenerationGlobalParams.themeCategoryOrdering`: safety net, event, rarity,
   faction, flavour, content type. The safety net removes all event and faction items first and a faction theme adds its own back, which
   supports rule 2: with "and" no faction item could ever come out. Seven items that carry both an event tag and a faction tag are found in
   one place only because of this reading: 안티움 암 웨이저 (닉스 성계 지역) and six skins of the 코르벨 armour (암석 파쇄 작업장).

Not read:

- Magazines that come with a gun (`SpawnWith`: 43 loot records add "the most similar" ammunition, and the files do not say how that is
  chosen). A magazine can therefore miss a kind of place where its gun is found; in 5.0.205 up to 51 of the 56 magazines on the site, by two
  kinds on average (mostly 고철 처리장 and 기타 장소).
- Slots that name an item through a `HarvestablePreset` (rocks, plants, drinks, ship parts). In 5.0.205 they add nothing: the ship parts in
  305 of them are already listed for the same kind of place.
- The seasonal lists (`specialEventArchetypes`: Luminalia, Day of the Vara, Darkwater), which put an extra item into any container while an
  event runs. The Vara list names three helmets of the site (필즈버리 다크 베어, 더 힐 호러, 으르렁 반둘). They are kept out of all other loot, so
  the page says "not found" for them all year. The Luminalia list names one skin of the C54, which is found anyway. Same in 4.10.
- `LootSubThemeModifier_Ignore` (new in 5.0): 14 faction themes name themes that their choice should not apply. `choicesOf()` reads only name, weight
  and tags, so nine weapon versions at the Nyx I sites miss 닉스 성계 지역. Eight of them ("Tripwire") show it through another version of the
  same weapon; the P8-SC "Epoque" counts as not in the table (the page says 9 of 13 versions, the files give 10). An independent count of all
  55,041 item and place pairs found no other difference (review, 2026-12-25).
- 헬리온 VII 미사일 has its only place from a loose-item record (`V3SubHarvestableConfig_S7_ShipMissiles`) that no crate set, entity or level file uses.

If CIG documents these behaviours differently, change the rule in the script header and here together.

Family names are hand-written from preset names, so a family is only named after a place when the game data ties the name to that
place. Review fix (2026-12-04): `LootGeneration_SlotPreset_Kaboos` is the Nyx station `Nyx_Kaboos` (StarMapObject; "QV" in the Korean
patch), so it belongs to 닉스 성계 지역, not to a "mission ship" family; the bare `LootGeneration_SlotPreset` and
`LootGeneration_SlotPreset_FoodandDrink` name no place and go to 기타 장소. A loot entity that is not an NPC (a carryable box) counts as a
container, never under NPC.

## Coverage (build 5.0.205.33738)

- 4,595 items have at least one family; 4,213 of the 4,330 `CanGenerateAsLoot` items are reached. 4,209 items (92 %) carry a rarity grade;
  the other 386 have no rarity tag in the game data.
- Site data matched: personal gear groups 436 / 564 (variants 2,399 / 3,180), attachments 149 / 154, ship parts 105 / 1,602
  (power plants, shields, coolers, quantum drives, missiles, mining modules, a few guns). In the 128 gear groups that are not found no variant
  carries `CanGenerateAsLoot` and no table lists one (three of them are in the seasonal list named above).
- File size about 1.0 MB (about 260 KB with gzip), loaded only when an item detail opens.
