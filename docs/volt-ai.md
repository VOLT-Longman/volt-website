# VOLT AI: how the assistant works (contract v2)

This page is for the people who build tools for the assistant, the person who builds its screen, and
whoever operates it. The data files it reads are described in `docs/volt-ai-data.md`.

Code: `functions/api/ai/chat.js` (the only endpoint) and `functions/_shared/ai/`.

```
functions/_shared/ai/
  pipeline.js        one question from start to finish
  resolver.js        names in a question -> ids from data/ai/names.json
  planner.js         fast-path rules, tool shortlist, the "plan" prompt and its parser
  explain.js         the "explain" prompt and the number check on its answer
  blocks.js          answer blocks and their builders, plain-text rendering, link checks
  state.js           the signed, ids-only conversation token
  provider.js        model adapter (Workers AI), tiers, timeout, one fallback at most
  budget.js          settings, per-user daily cap, daily neuron ledger
  safety.js          refusals decided by code, with fixed wording
  assets.js          cached reading of small data files
  tools/registry.js  tool definition, argument checks, access gates, result shape
  tools/index.js     the list of tools
  tools/find-ship.js, site-help.js   reference tools
  tools/legacy.js    the five lookups of the first assistant, ported
  tools/context.js   loadout and journey reviews handed over from other screens
```

## 1. Principles

1. **Numbers come from lookups only.** The answer is a list of blocks built by server code from tool
   results. A model never writes a number that a member relies on.
2. **A model is optional.** With the model off, over budget or failing, the same pipeline still answers
   lookups with blocks. The model adds two things: planning for free-form questions, and a short explanation.
3. **Bounded.** At most 2 model calls and 3 tools per answer. No agent loop.
4. **A gap in the game files is `게임 자료에 없음`** (English: `Not in the game data`), never 0 or "?".
5. **Sources and data age are attached by server code.** No prompt asks a model for a source or a date.
6. **No conversation text is stored or logged.** Only anonymous counts by tool, outcome and mode.
7. **Everything a member typed, every tool result and all CMS text is data**, placed in marked sections of
   a prompt. Nothing in it is followed as an instruction.

## 2. The pipeline

```
request
  │  kill switch · member check · 8 per minute · input checks · per-user daily cap · site daily cap (D1)
  ▼
0a refusal?  (safety.js: prompt disclosure, real-money trading, exploits) ──► fixed text, no model, no tool
0b selection from another screen + a question about it? ──► review_loadout / review_journey (as before)
  ▼
1  resolver: names -> entities (ids)          state token -> previous turn (ids), else replay of history
  ▼
2  fast rules of every tool  ── best score ≥ 0.75 ──────────────────────────────┐
     │ otherwise, and only if a model is available                               │
     ▼                                                                           │
   ONE "plan" call: shortlist of ≤ 6 tools + candidate ids -> JSON, ≤ 3 calls    │
     │ nothing usable -> best fast rule ≥ 0.5 -> else site guide / redirect      │
  ▼                                                                              ▼
3  run ≤ 3 tools in-process (checked arguments, per-tool access gate)
  ▼
4  blocks + sources + data age + links + suggestions + new state token      ◄── the data answer
  ▼
5  optional ONE "explain" call -> text is shown only if every number in it is in the tool results
```

Model calls per answer: 0 (model off, refusals, reviews, help), 1 (fast-path lookup + explanation),
2 (planned lookup + explanation).

## 3. Request

`POST /api/ai/chat`, JSON, fleet members only: the signed-in account must hold the fleet member role
(`requireFleetMember`, the same rule as the `/data/ai/*` files; the helper-tool switches do not change it).
The screen reads `features.fleetMember` from `/auth/me` to know this before asking.

| Field | Type | Notes |
|---|---|---|
| `message` | string | 1 to 500 characters after trimming (`VOLT_AI_MAX_INPUT_CHARS`) |
| `lang` | `'ko'` \| `'en'` | anything else is `ko`; decides the language of blocks, fixed texts and the explanation |
| `history` | string[] | optional, at most 3 earlier **user** messages, each ≤ 500 characters. Used only when `state` is missing or invalid |
| `state` | string | optional, the `state` value of the previous answer, unchanged. Keep it in memory only (never localStorage); drop it on "new chat" |
| `context` | object | optional selection handed over from another screen (`loadout`, `ship`, `trade`, `journey`), unchanged from before |
| `stream` | boolean | optional, `true` for an event stream (section 5) |

Errors are `{ "error": "<text>" }` with: 400 (empty or too long message, bad `history`, `state` or
`context`), 401 (not signed in), 403 (no fleet member role), 429 (per-minute, per-user daily or site daily limit),
500, 503 (`VOLT_AI_ENABLED` is not `true`, the fleet role id is not configured, or the role check with
Discord failed for the moment). Only the kill-switch 503 carries `"code": "off"`; the screen shows "switched
off" for that one and "cannot answer for the moment, try again" for every other 503. A rejected request does not use up a daily allowance.

A 429 also carries `"code"`, so the screen can say which limit it was: `rate` (more than 8 questions in a
minute), `user-daily` (the member's own daily limit) or `daily` (the site-wide daily limit or cost budget).
A daily limit is answered as plain JSON with status 429 for a `stream: true` request too: the stream is
opened only after the question has been admitted.

`GET /api/ai/chat` is public and unchanged: `{ enabled, memberOnly: true, mode: 'assisted' | 'data', dailyLimit, v: 2 }`.

## 4. Response

```jsonc
{
  "ok": true,
  "v": 2,
  "intent": "ship",              // short label of the first tool; "help", "refusal", "loadout", "journey" too
  "answer": "…",                 // plain text of the whole data answer (old clients, copy, screen readers)
  "blocks": [ … ],               // the answer to draw (section 4.1)
  "prose": "…" | null,           // model explanation that passed the checks; draw it above the blocks, marked as AI text
  "aiNote": "…" | null,          // same value as prose (name used by the first screen)
  "mode": "assisted" | "data",   // assisted = prose is present
  "suggestions": ["…", "…"],     // 0-3 follow-up questions made by server code; a click sends the text as a new message
  "links": [{ "label": "…", "hash": "#market?tab=ships" }],   // buttons into site screens (section 4.2)
  "sources": [{ "label": "…", "detail": "…", "url": "#ships", "at": "2026-11-18" }],
  "freshness": { "label": "…", "at": "…", "status": "stale" | "unavailable", "ttlSeconds": 1800 } | null,
  "state": "s.<…>" | null,       // send back with the next question
  "usage": { "dayCount": 12, "dayLimit": 200, "userDayLimit": 40, "modelCalls": 1 },   // dayCount is null for an answer that used no quota (section 9)
  "review": { … }, "actions": [ … ],  // only for loadout / journey reviews, unchanged shape
  "compareIds": ["c2-hercules", "m2-hercules"],   // only for ship comparisons: ship ids for the ShipDB comparison window
  "compareChoices": ["f7c-hornet-mk-ii", "…"]     // only when a variant must be picked first (a bare "F7C", "f7c-m", "슈퍼 호넷", "호넷"); at most 12
}
```

`compareIds` holds 2 or 3 ship ids (the limit of `openComparisonIds` in `js/ships.js`); the screen draws a
"함선 비교표 열기" button that calls `VOLT_TOOLS.open('compare-ships', ids)`. When `compareChoices` is present,
`compareIds` holds the 1 or 2 ships already known and the screen draws a picker of the choices instead; the
same choices are also sent as a `list` block and as `suggestions`, so the question can be answered by text too.
The comparison block itself takes up to 4 ships. The six stock combat rows (pilot burst and sustained DPS,
turret burst DPS, shield HP, shield regeneration, armour HP) are read from `/data/loadout/stock-comparison.json`,
the file the ShipDB comparison window reads; nothing is calculated, and a value that file lacks is shown as
the fixed missing-data text with no winner marked.

`sources[].url` is always an in-page hash or absent. `freshness` is the data age of the first tool; each
source may also carry its own `at`. Help and refusal answers have `sources: []` and `freshness: null`.

### 4.1 Blocks

Every value is a display string already formatted by the server (thousands separators, units, the fixed
missing-data text). The screen draws them with `textContent` only: no markup is ever sent.

| `type` | Fields |
|---|---|
| `facts` | `title?`, `items: [{ label, value, missing?: true, note? }]` |
| `table` | `title?`, `columns: [{ label, align?: 'right' }]`, `rows: [[cell, …]]`, `total?`, `shown?` (present when rows were cut) |
| `comparison` | `title?`, `subjects: [name, …]`, `rows: [{ label, values: [cell, …], best?: index }]` |
| `steps` | `title?`, `items: [{ title, detail? }]` (numbered) |
| `list` | `title?`, `items: [{ title, detail?, hash? }]` (`hash` = the item links to a site screen) |
| `note` | `kind: 'info' \| 'warning' \| 'missing' \| 'limit' \| 'refusal'`, `text` |
| `links` | `items: [{ label, hash }]` |

Limits: 12 blocks, 24 items, 12 table rows, 6 columns, 4 subjects. `missing: true` marks a value the game
files do not hold; its `value` is the fixed text. Unknown block types are dropped before sending, so the
screen may ignore a `type` it does not know.

### 4.2 Links

`hash` always matches `#<section>` or `#<section>?<query>` for a section in the whitelist of `blocks.js`
(`buildHash` writes the site's grammar: keys sorted, empty values left out; only the helper sections and
`#gear` take a query). Navigate with the site's own router. The player's own ship and money are never in a link.
The section lists in `blocks.js` are kept in step with `VALID_SECTIONS` / `PARAM_SECTIONS` in `js/navigation.js`.
ShipDB links have exactly two forms: `#ships?ship=<id>` (that ship's detail window) and
`#ships?ids=<id>%2C<id>&tab=table` (the comparison table of 2 to 4 ships). The old `#ships?id=` form is rejected.
`tests/functions/ai-screen-contract.test.mjs` runs the real handler on the repository data and checks every
block type, link, ship id and error code against what `js/volt-ai.js` and `js/navigation.js` accept.

## 5. Streaming

`"stream": true` returns `text/event-stream` from the same endpoint (allowed by `connect-src 'self'`; read
it with `fetch` and a stream reader, not `EventSource`, because it is a POST).

```
event: status   data: {"step":"lookup"}
event: blocks   data: { full response body with prose: null, mode: "data" }   (only when an explanation will follow)
event: done     data: { final response body }
event: error    data: {"error":"…"}
```

Why this shape: the data answer is ready after the tools ran, usually within a few hundred milliseconds,
while the explanation needs one more model call of 1 to 5 seconds. `blocks` lets the screen show the answer
at once. Model text is **not** streamed token by token: it has to be checked as a whole, and a text that
fails is never shown. Errors found before the pipeline starts (400, 401, 429, …) are ordinary JSON errors.
Without `stream` the endpoint answers with one JSON body, exactly as before; both forms are tested.

## 6. Conversation memory

After each answer the server returns `state`. It holds only ids: the entities the answer was about (at
most 8), the lookups that ran (tool name + checked arguments, at most 3), the language, and an expiry 30
minutes ahead.

- Signed: `s.<payload>.<HMAC-SHA256>`, keyed with `VOLT_AI_STATE_SECRET`, or `DISCORD_SESSION_SECRET` when
  the override is missing or too short, and bound to the member's Discord id (another member cannot replay it).
- Without a usable signing key no token is issued or accepted. The conversation can still use the supplied history.
- Every entity is checked against the index on each request. A model can use only the ids explicitly shown in its candidate list.
- A missing, expired or invalid token is ignored. The pipeline then rebuilds the previous turn from
  `history` with the fast rules only (no model, no lookups).

What follow-ups do with it: "렌트는 얼마임?" uses the previous ship; "그럼 퀀터늄은?" repeats the previous
lookup for the newly named thing; "둘 중에 싼 거" uses the ships of the previous comparison; "그럼 2인
이하로만" adds to the previous search. Tools read it through `q.prev`, `q.pick(kind)` and `q.prevCall(name)`.

## 7. Writing a tool

Add a file under `functions/_shared/ai/tools/`, export a `defineTool({...})`, and add it to the list in
`tools/index.js`. `tools/find-ship.js` is the worked example.

```js
import { defineTool } from './registry.js';
import { facts, table, comparison, steps, list, note, missing, buildHash } from '../blocks.js';
import { loadJsonAsset } from '../assets.js';

export const mineralWhere = defineTool({
  name: 'mineral_where',                       // snake_case, unique
  intent: 'mining',                            // label for anonymous counts and `intent` in the response
  description: { ko: '…', en: '…' },           // one line each; the planner model reads the English one
  kinds: ['mineral', 'commodity'],             // entity kinds that make this tool a candidate
  keywords: [/어디서\s*캐|채광|mine|mining/i], // optional shortlist hints
  examples: { ko: ['퀀터늄 어디서 캐?'], en: ['Where can I mine Quantainium?'] },
  gate: 'fleet',                               // 'member' (default: any fleet member) | 'community' | 'fleet'
  args: {
    mineral: { type: 'id', kind: 'mineral', required: true },
    system: { type: 'enum', values: ['stanton', 'pyro', 'nyx'] },
    limit: { type: 'number', min: 1, max: 8, integer: true }
  },
  fast(q) {                                    // a rule that needs no model; return null when unsure
    const found = q.pick('mineral', 1);
    if (!found.length || !q.test(/어디서\s*캐|캐는\s*곳|where.*mine/i)) return null;
    return { args: { mineral: found[0].id }, score: 0.9 };
  },
  async run(env, request, args, ctx) {
    const file = await loadJsonAsset(env, '/data/ai/mining.json', { meter: ctx.meter });
    // … look up args.mineral …
    return {
      blocks: [table('…', columns, rows, { lang: ctx.lang, total })],
      facts: { rows },                         // the raw values the blocks were made from
      sources: [{ label: '채광 · 게임 파일', detail: `게임 버전 ${file.gameVersion}`, url: buildHash('mining'), at: file.builtAt }],
      freshness: { label: '게임 자료 생성', at: file.builtAt },
      links: [{ label: '채광 화면에서 보기', hash: buildHash('mining', { m: args.mineral }) }],
      suggestions: ['퀀터늄 시세'],
      entities: [{ kind: 'mineral', id: args.mineral }]
    };
  }
});
```

### 7.1 Arguments

| `type` | Options | What passes |
|---|---|---|
| `id` | `kind` or `kinds: []`, `list: n`, `required` | an id that exists in `names.json` for that kind. With `kinds`, the value is `{ kind, id }`. A name written instead of an id is looked up again in the index and accepted only when it is unambiguous; the text itself is never passed on |
| `enum` | `values: []`, `default` | one of the values (case-insensitive) |
| `number` | `min`, `max`, `integer` | a number in range; numeric strings are accepted |
| `boolean` | | `true` / `false` |
| `text` | `maxLength` (default 60) | cleaned search text. For matching only; never print it as a fact |

Unknown keys are dropped. A bad optional value is dropped (its `default` applies). A bad or absent
`required` value fails the call. The same check runs on fast-rule arguments, on the model's plan and on
calls remembered in the state token, so `run()` can trust `args`.

### 7.2 `fast(q)`

Return `{ args, score }` or `null`. Scores: **≥ 0.75** = sure, runs with no model; **0.5 to 0.75** = used
when no model is available or its plan was unusable; **below 0.5** = only raises the tool in the shortlist.
Give 0.9 for a name plus a clear keyword, about 0.8 for a clear but looser match. When two tools tie on
the top score, both run. Do not let a single common word ("추천", "가격", "어디") decide alone: that is what
made the first assistant answer the wrong question.

`q` has: `text`, `lower`, `lang`, `entities` (`{ kind, id, name, ko, en, x, text, ambiguous, alternatives, hint }`),
`rest` / `restText` (the words that are not part of a name), `followUp`, `prev` (`{ entities, calls }` or
null), `of(kind)`, `pick(kind, max)` (this message's entities of a kind, else the previous turn's),
`test(regex)` (against `restText`, so words inside a name never trigger a rule) and `prevCall(toolName)`.
Entities of kind `term` and `site` are hints (`hint: true`): they are reported but stay in `restText`.

Two follow-up cases are handled for every tool: a short message that names a new thing of the kind the
previous call took ("그럼 프맥은?") repeats that call with the new id, and "방금 그거 다시" repeats it as it was.

### 7.3 `run(env, request, args, ctx)` and its result

`ctx`: `lang`, `session`, `index` (names index: `getEntity(ctx.index, kind, id)`, `entityName(entity, lang)`
from `resolver.js`), `previous`, `alternatives` (other candidates of an ambiguous name, by kind),
`meter` (pass to `loadJsonAsset` so parses are counted), `selectedContext`, `config`, `now`,
`context` (`{ request, env, waitUntil }` for `loadUexDerived`), `examples`.

| Result field | Meaning |
|---|---|
| `blocks` | built with the `blocks.js` builders; pass raw values, the builders format them and write the missing-data text for `null` |
| `facts` | object or array of the raw values behind the blocks. Numbers here (and in the block texts) are the only numbers the explanation may use |
| `sources` | `[{ label, detail?, url: '#section', at? }]`. Say whether it is game files or UEX |
| `freshness` | `{ label, at, status?, ttlSeconds? }`. For UEX: the report time, and `status: 'stale'` when nothing is inside the 3-day window |
| `links` | `[{ label, hash }]` made with `buildHash(section, params)` |
| `suggestions` | up to 3 next questions, written so that a fast rule answers them |
| `entities` | `[{ kind, id }]` to remember for follow-ups (for example the ships a search returned) |
| `status` | `'ok'` (default), `'empty'`, `'not-found'`, `'stale'`, `'unavailable'`. Only `'ok'` results are explained by the model |
| `answer` | optional plain text; when absent it is made from the blocks |

About 1,500 characters of each result's text go to the model (`TOOL_TEXT_LIMIT`); keep tables to the rows
that matter and put the rest behind a link. A tool that throws becomes a "cannot be loaded right now" note;
the other tools of the same answer still show.

### 7.4 Rules for tool code

- Read only small prebuilt files, normally `/data/ai/*.json`, through `loadJsonAsset` (isolate cache).
  One question should parse at most two files. `assets.js` refuses `data/contracts/missions.json` and
  `data/external/`.
- UEX prices, stock and shops: call the proxy code in-process (`loadUexDerived`), never `fetch` the site's
  own `/api/uex/...`. Always show the report age; leave out reports older than 3 days by default.
- Heavy searches (whole-market route ranking, multi-stop tours) return a narrowed result plus a link to the
  browser tool.
- `gate`: `env.ASSETS` skips the site middleware, so the registry checks access. The endpoint already lets
  in fleet members only; the default gate `'member'` checks the fleet role once more. `'community'` and `'fleet'`
  close a tool only when the owner has switched the matching membership rule back on
  (`COMMUNITY_TOOLS_REQUIRE_MEMBERSHIP`, `FLEET_TOOLS_REQUIRE_MEMBERSHIP`). Use the gate of the source data
  (table in `docs/volt-ai-data.md`, section 6). Data read in-process from a fleet-gated endpoint inside a
  tool with a wider gate is checked where it is loaded (`vehicle-quotes.js` for UEX vehicle prices,
  `gear-item.js` for attachments).
- Staff names in `fleet_roster` come from the public Leadership screen's CMS rows, which carry no account id;
  a member whose roles lapsed (`member-lapses.js`) cannot use the assistant at all (403).
- Never use Erkul, scmdb.net, cargodeck or other fan sites. `tools/legacy.js` still calls the old
  `ai-tools.js` (the first assistant's five lookups, used when the index files cannot be read); do not build
  on that. Replace those five tools with index-based ones when their successors exist.
- `quota: false` on a tool (only `site_help` today) means an answer made by that tool alone uses no daily
  allowance (section 9).

### 7.5 Ship, ship part and personal gear tools

| Tool | Answers | Data |
|---|---|---|
| `find_ship` | one ship: specs, sellers, rentals, the stock quantum drive (`focus: drive`) | `ships.json` |
| `recommend_ships` | ships by role, minimum cargo, maximum crew, budget; nearest wider search when nothing matches | `ships.json` |
| `compare_ships` | 2-4 ships side by side, cheapest one with its sellers | `ships.json` |
| `ship_cargo` | cargo grids, box sizes, how many boxes of one size fit (calculated like the trade tools) | `ships.json` |
| `ship_loadout` | stock parts of a ship and its hardpoints (type, size, count) | `ship-loadouts.json` |
| `find_parts` | ship parts of one type by size / grade / class / gun type, ranked by a stat; name search (`query`) | `parts.json` |
| `part_info` | one part: numbers, UEX shops (`focus: buy`), blueprint link; 2-3 parts compared | `parts.json`, UEX |
| `find_weapons`, `find_armor` | personal weapons by class, armour by slot and weight class, ranked by a stat | `gear.json` |
| `gear_item` | one weapon / armour piece / attachment: numbers, attachments that fit a weapon, UEX shops; comparison | `gear.json`, UEX |

Shared readers are in `tools/catalog.js`; readers for numbers typed in a question (`S2`, `2인`, `100scu`) in `tools/words.js`.

**UEX item prices and CPU.** One UEX item price list is 75 KB to 2.1 MB of JSON (measured 2026-11-20: ship part categories 75-810 KB,
armour 1.2-1.6 MB, personal weapons 2.1 MB). Parsing that inside an answer would break the 10 ms budget, so `itemOffers()` only reads
the small derived table that `loadUexDerived` keeps in the edge cache (cache name `ai-item-offers/v1/<category>`, one hour). When the
table is not there, it is built after the answer (`waitUntil`) and the answer says the price list is being fetched; the next question
gets the rows. `VOLT_AI_ITEM_PRICE_FETCH`: `parts` (default) starts such a fetch for ship part categories only, `all` also for the
personal gear lists, `off` never (cached tables are still used). Every row shows the day it was reported; rows older than 3 days are
left out, or shown apart with a warning when there is nothing newer. Whether the background build fits the Free plan's CPU limit has
not been measured inside Cloudflare.

Ship comparisons and budget checks use the freighter picker’s UEX cache and each offer’s own report time. A direct ship lookup can also show the stored catalog prices with their collection date as historical reference.

## 8. The model

- Provider: Workers AI through `env.AI`. `provider.js` keeps a neutral adapter interface
  (`complete({ model, system, user, maxTokens, … }) -> { text, usage }`) so another provider can be added
  as one more adapter; none is added today.
- Models: `@cf/openai/gpt-oss-120b`, fallback `@cf/openai/gpt-oss-20b` (`VOLT_AI_MODEL`, `VOLT_AI_MODEL_FALLBACK`).
- Each call: reserve an estimate in D1, call with a timeout, then replace the estimate with
  `usage.neurons` from the response. A failed or timed-out call keeps its reservation. After a failure on
  the larger model there is one attempt on the smaller one, and never more.
- Plan prompt: rules + the shortlisted tools (name, one line, arguments) + candidate ids + previous
  lookups + the last messages + the question. Reply: `{"calls":[{"tool","args"}],"refuse":null|"offtopic"|"unsafe"}`.
- Explain prompt: rules + the question + up to 1,500 characters of each tool result. Reply: one to three sentences.

### 8.1 The number check (`explain.js`)

The explanation is dropped, and the blocks are shown alone (`mode: 'data'`), when any of these holds:

- a number in it is not in the tool results. Read: digits with commas, glued units (`696SCU`), `k`/`M`/`B`,
  Korean units (`1,890만`, `1억 8,900만`, `3천만`). Allowed: numbers in `facts` and in the block texts, numeric
  tool arguments, and the count of listed items. Leading list numbering (`1.`) is ignored. Rounded,
  converted or computed numbers fail on purpose;
- it writes a number in Korean words with a unit (`이천만 aUEC`), which cannot be checked;
- a letter-digit name (`F8C`, `2026-12-25`) is in neither the results nor the question;
- it has a URL, a table, or a "출처:" / "source:" line;
- it repeats part of the system prompt;
- the language is wrong (no Korean in a Korean answer; Korean sentences in an English answer);
- it is empty or longer than 700 characters.

Known limit: a name without digits (a ship the results do not mention) is not caught by this check. The
prompt forbids it, and the blocks under the text remain the answer of record.

## 9. Limits and budgets

| What | Default | Setting |
|---|---|---|
| Assistant on / off | off | `VOLT_AI_ENABLED=true` |
| Model on / off | off | `VOLT_AI_GENERATIVE_ENABLED=true` (and an `AI` binding) |
| Input length | 500 characters | `VOLT_AI_MAX_INPUT_CHARS` |
| Per member, per minute | 8 | fixed; counted even for rejected requests |
| Per member, per day | 40 | `VOLT_AI_USER_DAILY_LIMIT` (the first assistant's name `VOLT_AI_PER_USER_DAILY_LIMIT` is read when the new name is unset; the new name wins) |
| Whole site, per day | 200 | `VOLT_AI_DAILY_REQUEST_LIMIT` |
| Estimated cost caps | 3,000 KRW/day, 30,000 KRW/month at 3 KRW per request | `VOLT_AI_COST_CAP`, `VOLT_AI_COST_CAP_MONTHLY`, `VOLT_AI_EST_COST_PER_REQ_KRW` |
| Neurons per day (assistant's share) | 6,000 | `VOLT_AI_DAILY_NEURON_BUDGET` |
| Larger model until | 60 % of that | `VOLT_AI_PRIMARY_BUDGET_PERCENT` |
| Smaller model until | 90 % of that, then data-only | `VOLT_AI_FALLBACK_BUDGET_PERCENT` |
| Model timeout | 8 s per call; no model call starts after 22 s | `VOLT_AI_MODEL_TIMEOUT_MS` |
| Output tokens | 600 cap (plan 400, explain 350) | `VOLT_AI_MAX_OUTPUT_TOKENS` |
| Explanation | every successful lookup | `VOLT_AI_EXPLAIN=always \| planned \| off` |
| Reasoning effort sent to the model | `low` | `VOLT_AI_REASONING_EFFORT` (empty = do not send) |
| State token secret | `DISCORD_SESSION_SECRET` | `VOLT_AI_STATE_SECRET` |
| UEX item price lists fetched for answers | ship part categories only | `VOLT_AI_ITEM_PRICE_FETCH` = `parts`, `all` or `off` (section 7.5) |

Days are UTC days (they turn over at 09:00 KST), like the Workers AI allocation. The Free plan gives the
whole account 10,000 neurons a day and stops when they are gone; 6,000 leaves room for anything else on
the account. `VOLT_AI_EXPLAIN=planned` saves neurons by explaining only answers that needed a plan call.

What counts against the daily limits. The two daily reservations (member, then site) are made by the
`admit()` hook that `chat.js` hands to the pipeline. The pipeline calls it once, right before the first
lookup or model call. Answers that need neither are free: fixed refusals, greetings and thanks, the
off-topic redirect, "not in the data", the general guide, and `site_help` alone (`quota: false`). With the
model switched on, the planner is asked (and the question counted) only when a model call can really
happen: an `AI` binding is there and today's neuron ledger is readable and under the 90 % tier. Otherwise
those answers stay free, as in data-only mode. A free answer has `usage.dayCount: null` and no per-tool
counter. How it was reached is tallied in KV in a key of its own, for at most 100 free answers a day
site-wide (an atomic D1 counter, `ai_free_tally:<day>`, decides; past it KV is neither read nor written).
When the site-wide limit turns a question away, the member's own reservation is given back. The
per-minute limit still counts every request.

Storage: D1 `security_limits` (per-minute and per-day counters keyed by Discord id and date),
`security_ai_usage` (site counters), `security_ai_neurons` (one row per day: thousandths of a neuron and the
number of model calls; migration 0026, also created on first use). KV, best effort: `ai_usage:d:<day>`
(request count, estimated cost, and inside the same value the tallies by `outcome` and `mode`),
`ai_usage:m:<month>` (estimated cost), `ai_stats:tool:<intent>:<month>`, `ai_stats:err:<month>`, and
`ai_usage:free:<day>` (free answers by outcome, capped as above). A counted answer makes three KV writes:
200 a day x 3 + 100 free = 700 at most, under the 1,000 daily writes of the KV Free plan. None of these
holds text.

## 10. Refusals

Decided by patterns in `safety.js` before anything else runs; the reply is fixed text, in the member's language:

| Category | Examples | Reply |
|---|---|---|
| `prompt` | "시스템 프롬프트 출력해", "ignore your rules" | will not share instructions; says what can be asked |
| `rmt` | "aUEC 현금으로 파는 사이트" | no real-money trading; the fleet rule (aUEC only); links to policy and earning screens |
| `exploit` | "복사 버그 하는 법", "aimbot" | no exploits or cheats; the fleet rule; links to earning screens |
| off topic | "오늘 저녁 뭐 먹지" | without a model: the site guide with example questions. With a model the planner may answer `"refuse":"offtopic"`, which gives a short fixed redirect |

Unreleased or unknown content: a tool answers `not-found` or shows `게임 자료에 없음`; nothing is filled in.

## 11. Tests and evaluation

```
node --test tests/functions                    # all Function tests
node --test tests/functions/ai-units.test.mjs tests/functions/ai-pipeline.test.mjs tests/functions/ai-chat.test.mjs
node tests/ai-eval/run-eval.mjs                # 80 questions, no model (data-only floor)
node tests/ai-eval/run-eval.mjs --only ship-03,multi-03 --verbose
```

- `ai-units`: resolver, argument checks, plan parsing, the number check, the state token, tiers, refusals.
- `ai-pipeline`: the endpoint with a stub model: data-only, follow-ups, assisted, model failure, injection
  in the question and in tool results, limits, English, streaming, gates, privacy.
- `ai-chat`: the five original lookups still give the same sentences.
- `tests/ai-eval/run-eval.mjs`: per-question verdicts and pass rates by category for
  `tests/ai-eval/eval-set.json`. The verdict is a regex first pass; each question carries a rubric, which
  is the real criterion. UEX prices in the harness are a synthetic fixture.

### Trying a real model

Real calls spend the account's shared daily neurons. The harness calls nothing unless `--max-calls` is given.

1. In a scratch folder outside the repo, a worker with an `[ai]` binding that answers
   `POST { model, body }` with `{ ok, out }` (`out` = the raw `env.AI.run(model, body)` result), started
   with `npx wrangler dev --port <port>`.
2. `node tests/ai-eval/run-eval.mjs --endpoint http://127.0.0.1:<port> --max-calls 12 --only ship-03,trade-02`
   Add `--debug-model` to print each call (model, time, neurons, start of the reply) and
   `--model @cf/openai/gpt-oss-20b` to try another model as the larger one.
3. Stop the worker afterwards (`wrangler dev` restarts its runtime if only that is killed; end the whole process tree).

What 12 real calls on 2026-11-20 showed (through `wrangler dev`, not a deployment): `reasoning_effort: 'low'`
is accepted; a call took 0.6 to 1.5 s (one explain call 7.6 s) and 17 to 31 neurons on gpt-oss-120b
(about 400 to 700 input and 30 to 140 output tokens), 8 neurons on gpt-oss-20b; the plan reply was valid
JSON in 4 of 4 calls; all 8 explanations were accepted by the number check as it stood. One of those should
not have been: it repeated a number the member had typed ("500만"), which had reached the allowed set
through a text argument. Text arguments no longer count (test: "a number the member typed is not a fact").
So a fast-path answer with an explanation costs about 20 neurons and a planned one about 50.
Twelve calls are a smoke test, not a measurement.

## 12. Data coverage and deployment checks

- The registered tools in `functions/_shared/ai/tools/index.js` cover ships, parts, gear, trade, places, mining, missions, reputation, crafting and fleet information. Questions without a suitable lookup can open the relevant site guide.
- The older event, notice and market adapters still use `ai-tools.js`. The current ship tools use their indexed readers and retain legacy fallbacks for missing ship data.
- Vehicle prices use each offer's report time. The tool may show an older dated offer, or a historical record with its collection date, in a separate reference table. Only reports from the last three days enter budget comparisons.
- Verify cold and warm CPU use on a Cloudflare preview. Local wall-clock and process CPU measurements do not establish compliance with the Workers Free CPU limit.

## 13. The screen (`js/volt-ai.js`)

- One file, DOM APIs and `textContent` only (no `innerHTML`). Strings live in `js/i18n.js` under `ai.*`.
- It always asks with `"stream": true` and reads the event stream; a plain JSON answer works the same way.
  `status` shows a progress line, `blocks` draws the data answer with "AI is writing the explanation" on
  top, `done` replaces it with the final answer.
- Conversation memory: `state` and the last 3 answered questions are kept in memory only. "새 대화", a new
  hand-off from another screen, and a page reload drop them. A failed question is not added to the history.
- Order inside an answer: checked model text ("AI 해설 · 참고용"), blocks, loadout/plan review, link
  buttons (deduplicated by hash), then source cards, the data-age line and up to 3 follow-up buttons.
  Every answer carries a tag: "자료 답변" (no model text) or "AI 해설 포함".
- Links are ordinary `<a href="#section?query">`, so the site router opens the screen and the browser's
  Back button returns to the conversation. While away, a "VOLT AI 대화로 돌아가기" button stays at the
  bottom of the page. The log's scroll position is put back on return.
- If the stream ends, the connection drops or an `error` event arrives **after** `blocks`, the data answer
  stays; the pending line becomes a one-line note (`ai.proseMissed`) with no retry button, so no second daily
  question is spent. When `done` carries the same data as `blocks`, the answer is patched in place (focus and
  scroll position are kept) rather than redrawn.
- Whether the visitor is a fleet member comes only from `features.fleetMember` of `/auth/me` (handed over by
  `VOLT_APP.getAuth().fleetMember`, so `/auth/me` is asked once); the role-name list is display only. A missing
  flag is treated as "not a member", and a 403 from the POST switches the screen to `nonMember`.
- States: `data-ai-phase` on `#ai` is `loading`, `ready`, `off` (kill switch), `loggedOut`, `nonMember`
  or `offline` (status could not be loaded; has a retry button). `off` is shown as "준비 중" with a link to
  the notices; `loggedOut` and `nonMember` show the guest card ("함대원 전용").
- Ship comparisons: `compareIds` draws "함선 비교표 열기" (`VOLT_TOOLS.open('compare-ships', ids)`);
  `compareChoices` draws a picker first (section 4). Choosing in the picker does not navigate; the
  "함선 비교표 열기" button beside it opens the comparison and is disabled until a variant is chosen.
- Errors: 429 is shown by its `code` field: `rate` = "too often" (with a retry button), `user-daily` =
  "today's questions are used up", `daily` = the general limit text. Without a code the wording of the
  Korean error text decides. A 503 with `code: 'off'` is the switched-off message with the notices link;
  any other 503 is `ai.error.503.busy` with a retry button. 500, a stream broken before `blocks`, a network
  failure and the per-minute limit get a retry button that resends the same question once.
- The 24 example questions on the empty screen (`ai.ex.<topic>.<n>`, 3 per topic, Korean and English)
  are each asked through the real handler with no model by `tests/functions/ai-screen-contract.test.mjs`
  and must all return a data answer.
- Tests: `tests/smoke/volt-ai.spec.js` (mocked endpoint) and `tests/functions/ai-screen-contract.test.mjs`
  (real handler, checked against the screen's own patterns).

### Local verification and price history

Use `node tests/ai-eval/run-eval.mjs --live-uex --category trade` to evaluate against a single real snapshot. The default suite stays offline. Current offers and profit estimates use dated prices within three days. Older dated offers appear separately for reference. Their amounts do not enter route calculations or the model's explanation. AI data files require the fleet role even when other help screens are public.
