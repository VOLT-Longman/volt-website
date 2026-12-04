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

Re-run it after a game patch (the file carries `gameVersion`). `--report` writes counts and the list of sources that came out empty.

## What the file says, and what it does not

- For each item (by game id): the **families** of places it can come out of (about 25 hand-written families such as 동굴,
  물류 센터, 지상 전초기지, 적대 NPC 소지품) and, per family, whether it is in a container, placed loose, or found on an NPC body.
- The item's **loot rarity tag** from the game data (커먼 · 언커먼 · 레어 · 에픽 · 전설; names from the Korean patch `mineabletype_rarity_*`).
- **No drop chance, never a percentage.** The game data holds only relative weights; how many times a container draws, and how empty
  slots are handled, are not in the files.
- **Exact sites are mostly unknown.** About two thirds of the presets are not referenced by any place file. A planet or moon name is only
  attached when the planet's own place file (`ObjectContainers/PU/system/<system>/<body>.socpak`) names the preset `HPP_<body>` directly.
  In build 4.10.201 those planet presets carry no loot items, so **no item has a planet name** yet.
- NPC loot is what a downed NPC or body adds when searched (`LootGenerationComponentParams`). Equipment the NPC wears is not included.

## Rules that are interpretations (re-checked 2026-12-04)

The probe (`C:\VOLT\fix-1203\loot-probe`) had 338 crate sources that selected nothing. Re-checked:

1. **Tags are a tree** (`TagDatabase`, each `Tag` lists its `children`). An item tagged `Rifle` also counts as having every tag above it
   (for example `FPS`). Without this, older `LootTable` archetypes that select by a parent tag (`FPS`, `Type`, `Sustenance`) select nothing.
   This was the main cause of the empty sources. After the fix 2 of 6,221 sources are empty: `ContrabandPico` asks for magazines tagged
   `Uncommon` and `..._Legendary_Orbageddon` asks for Antium armour tagged `Legendary`; no item in this build carries those tag pairs.
2. **Pool filter sequence modes.** `Cumulative` narrows (and), `Additive` adds back from the starting pool (or). The probe treated both
   as "and", which removed everything except event items in presets such as ASD, DC and SOO.
3. **Secondary choice layers** (faction, rarity, manufacturer): an item must match one choice in every layer to come out of that container.
   Layers with a catch-all choice ("Anything else") do not remove anything.
4. Items are drawn by tag only from the pool tagged `CanGenerateAsLoot` (3,898 items in 4.10.201). Items listed by class name are taken as listed.
5. A preset that is only used inside another preset is counted under the outer preset, not twice.

If CIG documents these behaviours differently, change the rule in the script header and here together.

Family names are hand-written from preset names, so a family is only named after a place when the game data ties the name to that
place. Review fix (2026-12-04): `LootGeneration_SlotPreset_Kaboos` is the Nyx station `Nyx_Kaboos` (StarMapObject; "QV" in the Korean
patch), so it belongs to 닉스 성계 지역, not to a "mission ship" family; the bare `LootGeneration_SlotPreset` and
`LootGeneration_SlotPreset_FoodandDrink` name no place and go to 기타 장소. A loot entity that is not an NPC (a carryable box) counts as a
container, never under NPC.

## Coverage (build 4.10.201.48085)

- 3,982 items have at least one family; 3,730 of the 3,898 `CanGenerateAsLoot` items are reached.
- Site data matched: personal gear groups 371 / 550 (variants 2,011 / 2,894), attachments 146 / 151, ship parts 105 / 1,581
  (power plants, shields, coolers, quantum drives, missiles, mining modules, a few guns).
- File size about 0.85 MB, loaded only when an item detail opens.
