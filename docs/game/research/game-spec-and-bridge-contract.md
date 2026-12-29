# The game spec and the bridge contract: what every engine adapter builds against

*Researched 2026-12-28. A dated record, not maintained.*

This is a proposed contract, not built code. The schema blocks are wrapped by width to save lines; run them through a formatter to read them. Marks: **[R]** a sibling report decided it (named). **[D]** derived from the code or from a report. **[N]** new here, and open to challenge. **[V]** changed or added by the second check; see Verification at the end. Code facts were read at commit `059862f`.

## 0. The short answer
- One file: **`game-spec.json`**. Export kind `GAME_SPEC_JSON`. Format id `inkquisitor-game-spec`, version 1. The name `story-game.json` is dropped. **[N]**, settles `game-dimension-fit.md` against `narrative-game-tools.md`.
- Two sister files: `inkquisitor-level-layout` (one a level) and `inkquisitor-asset` (one an asset). **[N]** Only the layout's schema is written here. The asset file has a field list in asset-pipeline §9 and **no schema yet**: the contract subphase must write it. **[V]**
- Adapters read these files only. They never read the database, and they never change the bible. **[R]** narrative-game-tools §10
- All positions are stored in the **glTF frame**: metres, right-handed, +Y up, front +Z. Each adapter converts once. **[D]** asset-pipeline §5
- Four findings the other reports missed:
  1. Generating C# for data types is code execution under our own rules. So **ship fixed data classes in the bridge package** and generate none (§5.2).
  2. A number on a relation field would **vanish from history without an error** if we only widened the template (§3.2). Today the template schema refuses one, so nothing is lost yet.
  3. The draft kind order still blocks links from screens and sounds to game things. The order below fixes it (§3.1).
  4. Unity's JSON overwrite **keeps the old value of a missing field**. So every field is always written (§9).
- The second check added four more: an export number inside the file breaks "same bible, same bytes" (§1.1); a condition would be read back as plain text by today's code (§3.2); opening a Unity project runs its code (§4); and the adapter had no way to run a read command (§6). **[V]**
### Formats checked, for shape only
| Format | Licence | What we take | Class |
|---|---|---|---|
| [LDtk JSON 1.5.3](https://ldtk.io/json/), [published schema](https://ldtk.io/files/JSON_SCHEMA.json) (read) | MIT, [file opened](https://raw.githubusercontent.com/deepnight/ldtk/master/LICENSE) | Every placed thing has an instance id (`iid`) apart from its definition. A reference carries ids, never names. A JSON Schema is published | INSPIRE |
| [Tiled JSON](https://doc.mapeditor.org/en/stable/reference/json-map-format/) | App GPL-2.0, [file opened](https://raw.githubusercontent.com/mapeditor/tiled/master/LICENSE.GPL); `libtiled` is BSD-2, [COPYING opened](https://raw.githubusercontent.com/mapeditor/tiled/master/COPYING) | Closed list of property types; object ids "unique across all objects" | INSPIRE |
| [Arcweave JSON](https://docs.arcweave.com/integrations/json) | Proprietary service, format documented | `exportVersion` is the number 1, and any other value makes the import fail. A file with none is still imported, as an old one: **do not copy that part**. Text kept apart by item id and language | INSPIRE |
| [articy JSON](https://www.articy.com/help/adx/Exports_JSON.html) | Proprietary | Nothing. Its help page covers the dialog, not the format | INSPIRE |
| [OpenUSD](https://openusd.org/) | TOST 1.0, [file opened](https://raw.githubusercontent.com/PixarAnimationStudios/OpenUSD/release/LICENSE.txt) | Up axis and unit are stated in the file. USD itself waits | INSPIRE now |
| [Unreal Data Table](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/DataTable) | Epic's engine terms | "If this is empty it uses Name for JSON" as the row key. Filling **empties the table first**. Epic's 5.9 `DataTableToolset` can also add, set and remove single rows (§9) | PROCESS |
| [glTF 2.0](https://raw.githubusercontent.com/KhronosGroup/glTF/main/specification/2.0/Specification.adoc) | CC-BY-4.0, stated in the file's header | The frame, metres, quaternion order XYZW | INSPIRE |
| [Archipelago](https://github.com/ArchipelagoMW/Archipelago) Rule Builder | MIT, [file opened](https://raw.githubusercontent.com/ArchipelagoMW/Archipelago/main/LICENSE) | Conditions as data. `Has` takes a count; `AtLeast` counts *child rules*, not items. Rules already go to and from a plain dictionary (`to_dict`, `rule_from_dict`). It also has `CanReach…`. Write ours in TypeScript | INSPIRE |

## 1. `game-spec.json`
### 1.1 Rules
| Rule | Mark |
|---|---|
| `id` is the bible element's id. It is made once and never comes from text. `key` is the slug: readable, and it may change. Match by `id` only | [R] narrative-game-tools |
| Every row and every link carries `source { id, version }`: the element or relation, and its version number then | [N] |
| Numbers are `{ "n": 12, "unit": "metre" }`. The unit comes from the template. It is never typed by hand | [N] |
| Player-visible text is `{ "textId": "<elementId>.<fieldKey>", "text": "…" }`. The text id survives a rewrite and a rename, so translations keep their place | [D] Arcweave shape |
| Tags are dotted words. Ours start with `ink.` and come from choices (`ink.kind.item`, `ink.rarity.rare`). The author's own start with `own.` | [N] |
| An empty field is written as `null`, never left out | [D] Unity's rule, §9 |
| Same bible, same bytes: UTF-8, LF, two spaces, sorted keys, rows and links sorted by id, no date, no machine name. The file's SHA-256 names it | [D] the bible bundle does the same |
| **No export number inside the file.** The draft had `specNumber` here. Change a thing and change it back, and the same bible gave different bytes; and every engine row would be rewritten at each export. The number is `GameDocument.number` (§7), and the file is named by its hash | [V] |
| `source.version` also moves when only a design note was edited. So an adapter compares a row **without** `source` before it calls the row changed | [V] |
| All live elements of game kinds go in, with their `status`. Engines build `SETTLED` rows unless the author asks for more | [N] |
| Story elements a game row points at (character, faction, setting, object, mood, texture, theme, world rule, plot beat) go in as `refs`: id, kind, key, name. Nothing else | [N] |
| A reader refuses an unknown `formatVersion` and an unknown member | [D] Arcweave, bundle format |

**Left out, and said so in `leftOut`:** design prose (goals, reasons, notes), summaries, manuscript text, interview answers, facts, comments, threads, version history, AI cost, people, absolute paths, and every row in Recently deleted. The author may add design prose with one switch (`detail: "WITH_DESIGN_TEXT"`). Default off, because this file lands in Git and others will read it. **[N]**

D3 holds: only text the author typed goes in as player text. A missing line is `null`, never a filled-in guess. **[R]** narrative-game-tools
### 1.2 JSON Schema
The shape below is the frame. The build adds one strict `fields` shape per kind, **generated from the templates by code**, so a template and its schema cannot drift. **[N]** Write it in Zod. **Generate** the JSON Schema with Zod 4's own [`z.toJSONSchema()`](https://zod.dev/json-schema) (draft 2020-12 by default; the repository already pins Zod `^4.6.7`), and let a test hold the committed file to the output. Do not write it by hand. What it cannot say stays in code: ids that must exist, conditions at most 3 deep and 16 atoms. **[V]**
<!-- schema:spec -->
```json
{"$schema": "https://json-schema.org/draft/2020-12/schema", "$id": "urn:inkquisitor:game-spec:1", "type": "object", "additionalProperties": false, "required": ["format", "formatVersion", "bookId", "language", "detail", "rows", "links", "refs", "leftOut"], "properties": {"format": {"const": "inkquisitor-game-spec"}, "formatVersion": {"const": 1}, "bookId": {"$ref": "#/$defs/id"}, "language": {"type": "string", "pattern": "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$"}, "detail": {"enum": ["DATA_ONLY", "WITH_DESIGN_TEXT"]}, "rows": {"type": "array",
"items": {"$ref": "#/$defs/row"}}, "links": {"type": "array", "items": {"$ref": "#/$defs/link"}}, "refs": {"type": "array", "items": {"type": "object", "additionalProperties": false, "required": ["id", "kind", "key", "name"], "properties": {"id": {"$ref": "#/$defs/id"}, "kind": {"$ref": "#/$defs/code"}, "key": {"$ref": "#/$defs/slug"}, "name": {"type": "string"}}}}, "leftOut": {"type": "array", "items": {"type": "object", "additionalProperties": false, "required": ["what", "count"], "properties": {"what": {"$ref": "#/$defs/code"}, "count": {"type": "integer", "minimum": 0}}}}}, "$defs": {"id": {"type": "string",
"pattern": "^[a-z0-9]{8,40}$"}, "code": {"type": "string", "pattern": "^[A-Z][A-Z0-9_]*$"}, "slug": {"type": "string", "maxLength": 80, "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$"}, "fieldKey": {"pattern": "^[a-z][a-z0-9]*(_[a-z0-9]+)*$"}, "source": {"type": "object", "additionalProperties": false, "required": ["id", "version"], "properties": {"id": {"$ref": "#/$defs/id"}, "version": {"type": "integer", "minimum": 0}}}, "number": {"type": "object", "additionalProperties": false, "required": ["n", "unit"], "properties": {"n": {"type": "number"}, "unit": {"enum": ["count", "point", "percent", "second", "millisecond",
"minute", "metre", "metre_per_second", "degree", "kilogram", "triangle", "pixel", "megabyte", "frame_per_second"]}}}, "text": {"type": "object", "additionalProperties": false, "required": ["textId", "text"], "properties": {"textId": {"type": "string"}, "text": {"type": "string"}}}, "condition": {"oneOf": [{"type": "object", "additionalProperties": false, "required": ["all"], "properties": {"all": {"$ref": "#/$defs/conditions"}}}, {"type": "object", "additionalProperties": false, "required": ["any"], "properties": {"any": {"$ref": "#/$defs/conditions"}}}, {"type": "object", "additionalProperties": false,
"required": ["is", "id", "atLeast"], "properties": {"is": {"enum": ["HAS", "DONE", "REACHED"]}, "id": {"$ref": "#/$defs/id"}, "atLeast": {"type": "integer", "minimum": 1}}}]}, "conditions": {"type": "array", "minItems": 1, "maxItems": 8, "items": {"$ref": "#/$defs/condition"}}, "value": {"anyOf": [{"type": "null"}, {"$ref": "#/$defs/number"}, {"$ref": "#/$defs/text"}, {"$ref": "#/$defs/condition"}, {"type": "string"}, {"type": "integer", "minimum": 1, "maximum": 5}, {"type": "array", "items": {"type": "string"}}]}, "fields": {"type": "object", "propertyNames": {"$ref": "#/$defs/fieldKey"},
"additionalProperties": {"$ref": "#/$defs/value"}}, "row": {"type": "object", "additionalProperties": false, "required": ["id", "kind", "key", "name", "status", "source", "tags", "fields"], "properties": {"id": {"$ref": "#/$defs/id"}, "kind": {"$ref": "#/$defs/code"}, "key": {"$ref": "#/$defs/slug"}, "name": {"type": "string"}, "status": {"enum": ["DRAFT", "IN_PROGRESS", "SETTLED"]}, "source": {"$ref": "#/$defs/source"}, "tags": {"type": "array", "uniqueItems": true, "items": {"type": "string", "pattern": "^(ink|own)(\\.[a-z0-9_]+)+$"}}, "fields": {"$ref": "#/$defs/fields"}}}, "link": {"type": "object",
"additionalProperties": false, "required": ["id", "type", "from", "to", "source", "fields"], "properties": {"id": {"$ref": "#/$defs/id"}, "type": {"type": "string"}, "from": {"$ref": "#/$defs/id"}, "to": {"$ref": "#/$defs/id"}, "source": {"$ref": "#/$defs/source"}, "fields": {"$ref": "#/$defs/fields"}}}}}
```

## 2. The level layout file
### 2.1 Who owns what
| Part | Owner | Where it lives |
|---|---|---|
| Which levels exist, how they join, what each needs, target minutes, rough size | **Author** | The bible (`LEVEL`, `leads_to`) |
| `rules` ("the table is near the wall") and `pins` ("put it exactly here") | **Author**, or proposed and then accepted | The layout file. Never the bible |
| `solved`: position, rotation, scale | **Derived** by code | The layout file. Safe to throw away and solve again |
| Meshes, light, terrain, art | The artist, in the tool | Blender, Maya, Unity, Unreal |

This keeps the rule in `narrative-game-tools.md` §4: geometry stays out of the bible. **[R]** A thing moved by hand in the engine comes back as a **proposed pin**, which the author accepts or not. It never moves the bible. **[N]**
### 2.2 Shape
<!-- schema:layout -->
```json
{"$schema": "https://json-schema.org/draft/2020-12/schema", "$id": "urn:inkquisitor:level-layout:1", "type": "object", "additionalProperties": false, "required": ["format", "formatVersion", "bookId", "levelId", "layoutNumber", "specSha256", "frame", "pieces", "markers", "rules", "solver"], "properties": {"format": {"const": "inkquisitor-level-layout"}, "formatVersion": {"const": 1}, "bookId": {"type": "string"}, "levelId": {"type": "string"}, "layoutNumber": {"type": "integer", "minimum": 1}, "specSha256": {"$ref": "#/$defs/sha"}, "frame": {"const": "GLTF_METRE_RH_Y_UP_FRONT_Z"}, "pieces": {"type": "array",
"maxItems": 2000, "items": {"type": "object", "additionalProperties": false, "required": ["id", "what", "size", "pin", "solved"], "properties": {"id": {"$ref": "#/$defs/local"}, "what": {"oneOf": [{"type": "object", "additionalProperties": false, "required": ["shape"], "properties": {"shape": {"enum": ["BOX", "RAMP", "CYLINDER", "STAIRS", "MARKER_MODEL"]}}}, {"type": "object", "additionalProperties": false, "required": ["assetId"], "properties": {"assetId": {"type": "string"}}}]}, "size": {"$ref": "#/$defs/size"}, "pin": {"$ref": "#/$defs/maybePlace"}, "solved": {"$ref": "#/$defs/maybePlace"}}}},
"markers": {"type": "array", "maxItems": 2000, "items": {"type": "object", "additionalProperties": false, "required": ["id", "type", "elementId", "relationId", "radius", "pin", "solved"], "properties": {"id": {"$ref": "#/$defs/local"}, "type": {"enum": ["PLAYER_START", "EXIT", "SPAWN", "PICKUP", "OBJECTIVE", "TRIGGER", "CHECKPOINT", "PATROL_POINT", "VIEWPOINT", "SOUND"]}, "elementId": {"type": ["string", "null"]}, "relationId": {"type": ["string", "null"]}, "radius": {"type": "number", "minimum": 0}, "pin": {"$ref": "#/$defs/maybePlace"}, "solved": {"$ref": "#/$defs/maybePlace"}}}}, "rules": {"type": "array",
"maxItems": 4000, "items": {"type": "object", "additionalProperties": false, "required": ["id", "rule", "a", "b", "value", "must"], "properties": {"id": {"$ref": "#/$defs/local"}, "rule": {"enum": ["NEAR", "FAR_FROM", "FACING", "INSIDE", "ON_TOP_OF", "ALIGNED_WITH", "NEXT_TO", "REACHABLE_FROM", "IN_VIEW_OF", "HIDDEN_FROM"]}, "a": {"$ref": "#/$defs/local"}, "b": {"$ref": "#/$defs/local"}, "value": {"type": ["number", "null"]}, "must": {"type": "boolean"}}}}, "solver": {"type": "object", "additionalProperties": false, "required": ["version", "seed", "inputSha256", "state", "unmet"],
"properties": {"version": {"type": "string"}, "seed": {"type": "integer"}, "inputSha256": {"$ref": "#/$defs/sha"}, "state": {"enum": ["NOT_SOLVED", "SOLVED", "PARTLY_SOLVED"]}, "unmet": {"type": "array", "items": {"$ref": "#/$defs/local"}}}}}, "$defs": {"sha": {"type": "string", "pattern": "^[0-9a-f]{64}$"}, "local": {"type": "string", "pattern": "^[a-z0-9]{8,40}$"}, "v3": {"type": "array", "minItems": 3, "maxItems": 3, "items": {"type": "number"}}, "size": {"type": "array", "minItems": 3, "maxItems": 3, "items": {"type": "number", "exclusiveMinimum": 0}}, "place": {"type": "object",
"additionalProperties": false, "required": ["position", "rotation", "scale"], "properties": {"position": {"$ref": "#/$defs/v3"}, "rotation": {"type": "array", "minItems": 4, "maxItems": 4, "items": {"type": "number", "minimum": -1, "maximum": 1}}, "scale": {"$ref": "#/$defs/size"}}}, "maybePlace": {"oneOf": [{"type": "null"}, {"$ref": "#/$defs/place"}]}}}
```
- `value` is metres for NEAR, FAR_FROM and NEXT_TO, degrees for FACING, and `null` otherwise. `must: false` is a wish. The solver may miss it and lists it in `unmet`.
- An EXIT names its `leads_to` relation. Two doors to the same level are two EXIT markers on one relation, because the database allows one relation of a type per pair (`BibleRelation`, unique on from, to, type). **[D]** The cost: both doors then share one `needs`. Two doors to one level with **different** keys cannot be written in v1. Either say so in the app, or put an optional `needs` on the EXIT marker later. **[V]**
- `specSha256` is a record of what was used, not the test for "out of date": it moves when any element in the bible moves. Judge a layout stale by its own level, the links it names and its assets, through `solver.inputSha256`. **[V]**
- An unmet `must` gives PARTLY_SOLVED. An adapter refuses to build it unless the author says so. No pieces means "not assessed". **[N]**
- A **pin wins** over the solver. Origin of every piece is the **middle of its base**, not its centre. **[N]** Stock cubes in the tools do not have their origin there, so each adapter offsets by half the height or builds its own box.
- Rounding: positions to 0.0001 m, quaternions to 6 decimals, then made unit length on read. Negative scale is refused. **[N]**
### 2.3 The exact transform to each tool
Input: position `(x, y, z)` in metres, quaternion `(qx, qy, qz, qw)`, scale and size `(sx, sy, sz)`.

| Tool | Frame | Position | Quaternion (x, y, z, w) | Scale, size | A turn of +θ about up becomes |
|---|---|---|---|---|---|
| Unity | left-handed, +Y up, front +Z, metre | `(-x, y, z)` | `(qx, -qy, -qz, qw)` | `(sx, sy, sz)` | Y turn of −θ |
| Unreal | left-handed, +Z up, front +X, **centimetre** | `(z, -x, y) * 100` | `(-qz, qx, -qy, qw)` | `(sz, sx, sy)` | yaw of −θ |
| Blender | right-handed, +Z up, front −Y, metre | `(x, -z, y)` | `(qx, -qz, qy, qw)` | `(sx, sz, sy)` | Z turn of +θ |
| Maya (Y up) | right-handed, +Y up, front +Z, **centimetre** | `(x, y, z) * 100` | same | same | Y turn of +θ |

The size in Unreal and Maya is also times 100. The scale is not. **[D]** from asset-pipeline §5. I checked the table by code: 2,000 random turns and scales per tool, each compared with the full matrix. All matched. A planted sign error did not. **That proves the arithmetic, not the tools.**

Traps:
- Blender's own quaternion order is W first. Send named members, never a bare list. Send quaternions to Unreal, never pitch and roll: their signs are easy to get wrong.
- These rows place *objects*. The *mesh* inside goes through the engine's own importer, which may face another way. For Unreal, asset-pipeline §5 gives a second route with the front on +Y. If the spike finds that one, the adapter needs one recorded extra turn per import route.
- Maya scenes may be Z up. Read the scene's up axis and unit first, and refuse what is not expected.
- **Proof before trust:** place `MARKER_MODEL` (an L block, 1 x 2 x 3 m) at a known spot in all four tools, read it back, and look at one picture. **[R]** asset-pipeline §5

## 3. Kinds, fields and relations
### 3.1 Order and waves
`ENGINE_TARGET, TECH_BUDGET, UI_SCREEN, AUDIO_CUE, ART_STYLE, CORE_LOOP, SYSTEM, MECHANIC, RESOURCE, ABILITY, ITEM, ENEMY, LEVEL, ENCOUNTER, QUEST, ASSET`, then `PREMISE` and the story kinds.
- A relation is declared only on the earlier kind (`template-schema.ts`). In the draft order a screen could not show a resource, and a sound could not play in a level, without editing first-wave templates later. So the three presentation kinds move up. **[N]**
- The cost: `listForInterview` sorts by this order and a whole-book session reads 60 elements at most (game-dimension-fit §3). Screens, sounds and a long list of assets now stand before the premise. A fair share per kind must ship **with** the first wave, not after it. **[V]**
- `ASSET` stays last but ships in the **first** wave, so `shown_by` works from day one. First wave: `CORE_LOOP` to `ASSET`, 11 kinds. **[N]** The draft had ten.
- All 16 enum values go into one migration. The code list holds only shipped kinds. **[R]** game-dimension-fit. `tests/unit/bible/templates.test.ts` holds the enum **equal** to `BIBLE_KINDS`, so that test changes in the same pull request. **[V]**
### 3.2 Two new field types
**`number`** **[N]**: the template gives `unit` (closed list in §1.2), `min`, `max`, `decimals` (0 to 3). The stored value stays a plain JSON number, which `decodeFieldValue` already returns. Empty is empty, never 0. Unknown is shown as "not set".

**`condition`** **[N]**: `all`, `any`, and three atoms: HAS (item, ability, resource), DONE (quest), REACHED (level). At most 3 deep and 16 atoms. No "not": a gate that closes again needs a different tool, and the reach check stays simple without it. `atLeast` is a count, and is 1 except for a resource or a stackable item.
- Atoms hold ids. The Markdown bundle writes slugs, as relations do.
- **`decodeFieldValue` cannot read one today.** It gives back a string, a number or a list of strings, and anything else as its raw text. A stored condition would come back as a line of JSON, and history, search and the page would show that line. `FieldValue`, `decodeFieldValue`, `sameFieldValue` (it compares objects by identity) and **both** snapshot schemas (`snapshot.ts` too: string, number or list only) must learn the type first. **[V]**
- A deleted element makes the condition **broken**. Broken is never "true" and never "open". The page says so.
- An `opens` link says "this helps". The condition says **how they combine**. Every atom must have its link: `opens`, `opened_by`, or `requires` between quests. A door with several links and no condition reads "not decided". **[N]**

**The hazard on relation fields.** `buildRelationSnapshot` (`src/lib/bible/relation-snapshot.ts`) drops every value that is not a string, and its schema allows strings only. Allow a number there and **the change is saved, but the history loses it with no error**. The template schema refuses such a field today, so this is a trap in the change, not a live bug. So the first task is relation snapshot format 2, with format 1 still readable, and a test that saves a number and reads it back from the version. Relation field types are also held to `text` and `richtext` in `template-schema.ts`. The other files a new type touches are listed in game-dimension-fit §3. **[D]**
### 3.3 First-wave fields
Text fields marked **P** are player text (new template flag `playerText`). All other text is design prose and stays out of the file by default. `!` is required. Every kind also gets `tags` (list, "Tags"), written to the row's `tags` as `own.…`. Labels and options are ours and neutral. **[N]**

| Kind | Fields: `key` type "Label" |
|---|---|
| `CORE_LOOP` | `repeated_action` text! "What the player repeats"; `return_reason` text! "Why they do it again"; `loop_minutes` number minute "Length of one round"; `variation` text "What changes each time" |
| `SYSTEM` | `purpose` text! "What it is for"; `rules` richtext! "Its rules"; `player_control` choice "Player's control" (`direct` Direct, `indirect` Indirect, `none` None); `failure_mode` text "How it can break" |
| `MECHANIC` | `player_action` text! "What the player does"; `rule` text! "The rule"; `feedback` text "What the player sees and hears"; `failure` text "What failing costs"; `input_kind` choice "Input" (`press`, `hold`, `aim`, `choose`, `move`, `automatic`); `duration_seconds` number second "Time it takes" |
| `RESOURCE` | `shown_name` text P "Name shown"; `purpose` text! "What it is for"; `start_amount` number count "Start amount"; `cap` number count "Most you can hold"; `lost_on_failure` choice "Lost on failure" (`none` Nothing, `some` Some, `all` All) |
| `ABILITY` | `shown_name` text P "Name shown"; `shown_text` text P "Text shown"; `effect` text! "What it lets the player do"; `cooldown_seconds` number second "Wait before reuse"; `reach_metres` number metre "Reach"; `power` number point "Strength"; `use_mode` choice "Use" (`active` Active, `passive` Always on) |
| `ITEM` | `shown_name` text P "Name shown"; `shown_text` text P "Text shown"; `use` text! "What it does"; `item_role` choice! "Role" (`tool`, `weapon`, `armour`, `consumable`, `key`, `material`, `keepsake`); `rarity` choice "Rarity" (`common`, `uncommon`, `rare`, `unique`); `stack_limit` number count "Most in one stack"; `power` number point "Strength"; `weight_kg` number kilogram "Weight" |
| `ENEMY` | `shown_name` text P "Name shown"; `behaviour` richtext! "How it behaves"; `counter` text! "How to beat it"; `threat` scale "Threat"; `health` number point "Health"; `damage` number point "Damage"; `move_speed` number metre_per_second "Speed"; `sight_metres` number metre "How far it sees"; `size_role` choice "Weight class" (`minor`, `standard`, `heavy`, `boss`) |
| `LEVEL` | `shown_name` text P "Name shown"; `goal` text! "The player's goal"; `path` richtext "The way through"; `pacing` text "Rise and fall"; `play_minutes` number minute "Minutes to play"; `width_metres`, `length_metres`, `height_metres` number metre "Rough width / length / height"; `place_type` choice "Type of space" (`indoor`, `outdoor`, `mixed`) |
| `ENCOUNTER` | `setup` text! "The setup"; `choices` list "The player's choices"; `win_state` text! "How it is won"; `lose_state` text "How it is lost"; `difficulty` scale "Difficulty"; `encounter_type` choice "Type" (`combat`, `puzzle`, `chase`, `stealth`, `talk`, `discovery`) |
| `QUEST` | `shown_name` text P "Name shown"; `shown_text` text P "Text shown"; `goal` text! "The goal"; `steps` list! "Steps"; `failure` text "What failing means"; `needs` condition "What it needs to start"; `quest_role` choice "Role" (`main`, `side`, `repeatable`) |
| `ASSET` | `purpose` text! "What it is for"; `asset_type` choice! "Type" (`character`, `creature`, `prop`, `building_piece`, `material`, `effect`, `audio`, `interface_art`); `look` richtext "What it must look like"; `triangle_limit` number triangle "Most triangles"; `texture_pixels` number pixel "Largest texture side"; `height_metres` number metre "Real height"; `skeleton` choice "Skeleton" (`rigged` Has one, `static` None) |

Where only the option value is shown, its label is the same word with a capital and spaces. Keys clear the reserved list (`name, slug, status, summary, kind, label`) and the 32-character bound.
### 3.4 Final relation list
Every relation has `why_it_matters` (text, a key the story templates already use), plus what is named in brackets: `amount` (number, count), `chance` (number, percent), `needs` (condition). Those three keys and `why_it_matters` are the **whole** set, so the `game-relations` pack covers four keys and later kinds add none. **[N]** Marks: **+** closes a known hole, **++** a hole found here.

| Declared on | Relations → target kinds |
|---|---|
| `ENGINE_TARGET` (2) | `sets` TECH_BUDGET; `ships` ASSET |
| `TECH_BUDGET` (2) | `limits` LEVEL, ASSET |
| `UI_SCREEN` (2) | `goes_to` UI_SCREEN; `uses` ASSET; ++`shows` RESOURCE, ABILITY, ITEM, QUEST |
| `AUDIO_CUE` (2) | `uses` ASSET; `carries` MOOD; ++`plays_in` LEVEL, ENCOUNTER; ++`signals` MECHANIC, ABILITY, ENEMY |
| `ART_STYLE` (2) | `governs` LEVEL, ASSET (LEVEL is ++); `carries` TEXTURE, MOOD |
| `CORE_LOOP` | `runs_through` MECHANIC; `pays_out` RESOURCE [amount] |
| `SYSTEM` | `contains` MECHANIC; `governs` RESOURCE |
| `MECHANIC` | `produces`, `consumes` RESOURCE [amount]; `uses` ABILITY; `obeys` WORLD_RULE; `expresses` THEME |
| `RESOURCE` | `converts_to` RESOURCE [amount]; +`pays_for` ABILITY, ITEM [amount]; +`earned_from` ENEMY, LEVEL, ENCOUNTER, QUEST [amount, chance]; ++`opens` LEVEL, QUEST; +`shown_by` ASSET; `is_in_the_world` OBJECT |
| `ABILITY` | `opens` LEVEL, QUEST; `granted_by` ITEM, LEVEL, QUEST; +`shown_by` ASSET |
| `ITEM` | `opens` LEVEL, QUEST; `found_in` LEVEL, ENCOUNTER [amount]; +`earned_from` ENEMY, LEVEL, ENCOUNTER, QUEST [amount, chance]; +`shown_by` ASSET; `is_in_the_world` OBJECT |
| `ENEMY` | `appears_in` LEVEL, ENCOUNTER [amount]; +`shown_by` ASSET; `is_in_the_world` CHARACTER, FACTION |
| `LEVEL` | `leads_to` LEVEL [needs]; ++`opens` LEVEL, QUEST; ++`opened_by` QUEST; `holds` ENCOUNTER; +`shown_by` ASSET; `set_in` SETTING |
| `ENCOUNTER` | `serves` QUEST; `plays` PLOT_BEAT |
| `QUEST` | `requires` QUEST; ++`takes_place_in` SETTING; +`shown_by` ASSET; `involves` CHARACTER, FACTION; `plays` PLOT_BEAT |
| `ASSET` | `depends_on` ASSET; `depicts` CHARACTER, SETTING, OBJECT |
- `earned_from` and `found_in` stay apart. "Found" lies in the world and becomes a PICKUP marker. "Earned" is paid out for winning or finishing.
- `leads_to` runs one way. A two-way door is two relations. A door that costs something has its price in `needs`; a price tag on a thing is `pays_for`.
- `opens` on a level means **any** way into it. The exact door is `leads_to.needs`.
- `converts_to` holds one number: how much of the first makes **one** of the second. `rarity` never sets `chance`.

## 4. Effect classes: one list
A command carries a **set** of classes. The strictest rule in the set wins. Ours, never the server's label. **[R]** both reports; the merge is **[N]**.

| Class | Means | Rule | mcp-router-security | model-layer |
|---|---|---|---|---|
| `READ` | Looks, changes nothing | Runs. Output is untrusted | READ | READ |
| `WRITE_SCENE` | Changes the open scene, undo group works | One approval a plan | WRITE_SCENE | WRITE_REVERSIBLE |
| `WRITE_FILE` | Adds or changes files in the author's project | Approval with the file list; checkpoint | WRITE_FILE | WRITE_REVERSIBLE |
| `DESTROY` | Deletes, replaces, or empties | Always asked, each thing listed; checkpoint | DELETE/OVERWRITE | DESTRUCTIVE |
| `EXEC_CODE` | Brings **new** code in: scripts, packages, plugins, raw Python, C#, MEL | Off. Expert mode, whole code shown, each time | EXEC_CODE | RUN_CODE |
| `BUILD` | Compiles, plays, tests or packages code **already there** | Approval; may be given for one run | BUILD | none |
| `NETWORK` | Leaves the machine | Host allowlist, asked | NETWORK | none |
| `PUBLISH` | Pushes to a remote or a store | Always asked. No command has it in v1 | PUBLISH | none |
- Writing into our own job folder is not `WRITE_FILE`. Writing a `.cs`, `.py`, `.uplugin` or C++ file into a loaded folder is `EXEC_CODE`.
- **Opening a Unity project already runs its code.** A class marked `InitializeOnLoad` runs when "Unity first loads your project" ([Unity](https://docs.unity.com/en-us/engine/current/script-reference/unityeditor/initializeonloadattribute)). So a command that has to **start** the Unity editor on the author's project is `BUILD` as well, even `project.check`. Treat Unreal the same until shown otherwise (UNVERIFIED). In an editor the author already opened it stays `READ`. Start Blender with `--disable-autoexec`, and Maya files with `executeScriptNodes=False` (blender, maya reports). **[V]**
- `BUILD` is split off because playing the author's game runs the author's code. It is not a read, and it is not new code. **[N]**
- Installing our own bridge is `EXEC_CODE`, once, on its own screen, with the package hash shown.

## 5. The command catalogue
### 5.1 Commands
Our ids are the same in every tool. The native name is the adapter's business. On the wire every write takes `planPath`, `planSha256`, `checkpointId` and `mode: "DRY_RUN" | "APPLY"`; §6 builds them from the plan and the capability. Every argument is a strict Zod shape. No command takes code, a shell string or an absolute path. **[D]** from the four tool reports; the shared ids are **[N]**.

| Command | Classes | Blender (batch) | Maya (plug-in, worker) | Unity (CLI + package) | Unreal (toolset + batch) | Read-back proof |
|---|---|---|---|---|---|---|
| `project.check` | READ | version, add-ons | version, up axis, unit | `ink.project check` | version, plugins, tool-list hash | the figures themselves |
| `scene.describe` | READ | yes | yes | yes | yes | object list with our ids, state hash |
| `views.capture` | READ | `render.sheet` | playblast | `ink.capture views` | `capture_views` | files exist, right size, not one flat colour |
| `asset.validate` | READ | yes | yes | in `ink.verify` | after import | result per check |
| `asset.import` | WRITE_FILE; DESTROY when it replaces | into the job file | into the scene (WRITE_SCENE) | import and prefab, `ink.prefab build` | `import_approved_asset` | size in metres, triangles, materials, path |
| `asset.prepare` (steps: `transform.normalise`, `mesh.clean`, `mesh.lods`, `mesh.collision`, `uv.auto`, `material.assign_maps`) | none on the project; output in the job folder | yes | clean and unwrap only | no | no | open the output in a second process and measure |
| `asset.export` (`GLB`, `FBX`) | WRITE_FILE only when it lands in the project | `export.gltf`, `export.fbx` | FBX, USD later | no | no | second process, plus the glTF validator |
| `rig.build` | none on the project | later | yes, from a template | no | no | joint names and counts against the template |
| `data.apply` | WRITE_FILE, DESTROY (only rows and tables we own) | no | no | `ink.data upsert` | `apply_data_table` | export again, compare every row |
| `level.greybox` | WRITE_SCENE, WRITE_FILE | `blockout.build` (job file) | later | `ink.level greybox` | `apply_level_spec`, box shapes | every id once, position within 1 mm, turn within 0.1° |
| `level.assemble` | WRITE_SCENE, WRITE_FILE | no | no | `ink.level assemble` | `apply_level_spec` | the same |
| `nav.bake` | WRITE_FILE | no | no | `ink.nav bake` | build paths | area above 0; path from start to each EXIT |
| `verify.run` | BUILD | no | no | `ink.verify run` | automation tests | the report, and **more than zero tests ran** |
| `project.package` | BUILD, WRITE_FILE | no | no | batch build | batch build | exit code, files, hashes |

Rules for all of them:
1. We change only things that carry **our id**. If such a thing differs from the last receipt, someone edited it by hand. Stop and ask: keep theirs, take ours, or make a pin.
2. The same plan run twice changes nothing the second time. A dry run lists created, changed, removed and untouched, with ids.
3. A success message is not proof. Read-back is. Each command has its own version, time limit and size limit.
### 5.2 No generated types
`unity.md` generates C# in one step and data in the next. Under §4 the first step is `EXEC_CODE`, which is off. **Ship the classes instead.** The kinds and field keys are a closed list in our templates. So the Unity package holds one fixed ScriptableObject class per kind (`InkItem`, `InkEnemy`…). **Unreal should do the same: ship the row structs as finished struct assets inside our plugin's content folder**, one set per engine version we support. The draft had each author's project make them with Epic's `UserDefinedStructToolset`. That toolset is listed for 5.9 only ([ue-mcp catalogue](https://ue-mcp.com/docs/native-tools), third party), it must be switched on, and each struct made this way gets its own hidden column names (§9). Shipped once, the names are the same everywhere. Whether a struct asset in a plugin works this way was not tested; keep the toolset as the fallback. **[V]** A new field is a new package version, not a compile in the author's project. The cost: author-made kinds (`CUSTOM`) stay out of the engines in v1. Writing gameplay code is a separate, later feature behind `EXEC_CODE`.

## 6. The adapter in TypeScript
One interface, four adapters, and a fake one built **first**. **[R]** mcp-router-security

```ts
export type Tool = 'BLENDER' | 'MAYA' | 'UNITY' | 'UNREAL';
export type Effect = 'READ' | 'WRITE_SCENE' | 'WRITE_FILE' | 'DESTROY' | 'EXEC_CODE' | 'BUILD' | 'NETWORK' | 'PUBLISH';
export type Sha256 = string & { readonly __brand: 'sha256' };
/** A path inside the linked project, '/' separators, already jailed by the broker. */
export type ProjectPath = string & { readonly __brand: 'project-path' };
export interface Installation { tool: Tool; toolVersion: string; executable: string; supported: 'YES' | 'UNTESTED' | 'NO' }
export interface Session { readonly instanceId: string; readonly tool: Tool; readonly toolVersion: string; readonly adapterVersion: string; readonly toolListSha256: Sha256; readonly projectRootSha256: Sha256; readonly mode: 'LIVE' | 'BATCH'; readonly commands: readonly CommandId[]; close(): Promise<void>; }
export interface Command<C extends CommandId = CommandId> { id: C; version: number; args: CommandArgs[C]; plan: { path: ProjectPath; sha256: Sha256 } | null /* null only for a READ command */ }
export interface CallOptions { callId: string; deadlineMs: number; signal: AbortSignal }
export interface State { stateSha256: Sha256; unsaved: boolean; busy: 'NO' | 'COMPILING' | 'PLAYING' | 'DIALOG_OPEN'; objects: readonly SeenObject[]; truncated: boolean }
export interface Change { op: 'CREATE' | 'UPDATE' | 'REMOVE'; inkId: string; where: string; fields: readonly string[]; editedByHand: boolean }
export interface DryRun { stateSha256: Sha256; effects: readonly Effect[]; changes: readonly Change[]; writes: readonly ProjectPath[]; truncated: boolean }
/** One use. The broker makes it from an approval; the adapter refuses any mismatch. */
export interface Capability { callId: string; instanceId: string; commandSha256: Sha256; stateSha256: Sha256; checkpointId: string | null; effects: readonly Effect[]; writes: readonly ProjectPath[]; expiresAt: string; mac: string; }
export type AdapterErrorCode =
    | 'NOT_INSTALLED' | 'VERSION_UNSUPPORTED' | 'BRIDGE_MISSING' | 'BRIDGE_VERSION' | 'TOOL_LIST_CHANGED' | 'AUTH_REFUSED' | 'NOT_CONNECTED' | 'PROJECT_MISMATCH' | 'BUSY' | 'UNSAVED_WORK' | 'STATE_CHANGED' | 'EDITED_BY_HAND' | 'INVALID_ARGS' | 'PATH_REFUSED' | 'CAPABILITY_REFUSED' | 'CHECKPOINT_REQUIRED' | 'UNSUPPORTED_COMMAND' | 'TOO_LARGE' | 'TOOL_ERROR' | 'COMPILE_FAILED' | 'TIMEOUT_BEFORE_START' | 'ABORTED_BEFORE_START' | 'NO_TESTS_RAN' | 'ROLLBACK_CONFLICT';
export interface AdapterError { code: AdapterErrorCode; detail?: string /* untrusted, bounded */; retry: 'SAFE' | 'AFTER_FIX' | 'NEVER' }
export type Result<T> = { ok: true; value: T } | { ok: false; error: AdapterError };
export interface Applied { changes: readonly Change[]; wrote: readonly { path: ProjectPath; sha256: Sha256 | null }[]; outputs: readonly Output[]; stateSha256: Sha256 }
/** Pictures, reports and measurements in our own job folder. Untrusted. */
export interface Output { kind: 'PICTURE' | 'REPORT' | 'LOG' | 'MODEL'; jobPath: string; sha256: Sha256; bytes: number }
export interface Observed { outputs: readonly Output[]; stateSha256: Sha256; truncated: boolean }
/** FAILED promises that nothing was changed. If that is not certain, the answer is UNKNOWN. */
export type ApplyOutcome =
    | { outcome: 'EXECUTED'; value: Applied } | { outcome: 'PARTIAL'; value: Applied; error: AdapterError } | { outcome: 'FAILED'; error: AdapterError } | { outcome: 'UNKNOWN'; reason: 'CONNECTION_LOST' | 'TIMEOUT' | 'EDITOR_EXITED' | 'APP_RESTARTED' | 'BAD_ANSWER' };
export interface ReadBack { verdict: 'MATCHED' | 'MISMATCHED' | 'NOT_ASSESSED'; checked: number; expected: number; differences: readonly Change[]; stateSha256: Sha256 }
export interface EditorAdapter {
    readonly tool: Tool;
    discover(signal: AbortSignal): Promise<readonly Installation[]>;
    connect(target: { installation: Installation; projectRoot: string }, o: CallOptions): Promise<Result<Session>>;
    read(s: Session, q: { inkIds?: readonly string[]; limit: number }, o: CallOptions): Promise<Result<State>>;
    /** Runs a command whose classes are exactly READ: no plan, no approval, no checkpoint. Any other is CAPABILITY_REFUSED. */
    observe(s: Session, c: Command, o: CallOptions): Promise<Result<Observed>>;
    dryRun(s: Session, c: Command, o: CallOptions): Promise<Result<DryRun>>;
    apply(s: Session, c: Command, cap: Capability, o: CallOptions): Promise<ApplyOutcome>;
    readBack(s: Session, c: Command, o: CallOptions): Promise<Result<ReadBack>>;
    /** Asks the open editor to let go of files and load them again. The checkpoint store swaps the files. */
    rollback(s: Session, step: { phase: 'RELEASE' | 'RELOAD'; paths: readonly ProjectPath[] }, o: CallOptions): Promise<Result<State>>;
}
```

`CommandId`, `CommandArgs` and `SeenObject` come from the Zod catalogue. The block passes `tsc --strict` with stand-ins for those three. `observe` and `Output` are **[V]**: before, `views.capture` and `asset.validate` could only run through `apply`, with an approval they do not need, and a test report had no way back. Behaviour, all **[N]** unless marked:
- `apply` **never throws** and never retries. After the command was sent, a lost answer is UNKNOWN. **[R]** model-layer, unity
- UNKNOWN is settled only by `readBack`. MATCHED makes the call EXECUTED. MISMATCHED with the old state hash makes it FAILED. Anything else goes to the author.
- `stateSha256` is taken in the dry run and checked again **inside** the tool at apply. A difference is `STATE_CHANGED`, and the approval is void.
- `readBack` with `checked: 0` is NOT_ASSESSED, never MATCHED (house rule 6).
- `callId` is sent to the tool, which keeps a short list of finished ids and refuses a repeat. `rollback` never deletes. The checkpoint store owns files, and puts one back only while its hash is what the batch left. **[R]** playtest-vcs

## 7. Database
### 7.1 Tables
All ids are cuids. All tables have `workspaceId`, `@@unique([workspaceId, id])`, a workspace-led index, and row-level security. States are TEXT under a CHECK, as `StressTest` does. **E** means encrypted. Names from model-layer are kept. **[R]** The columns are **[N]**.

| Table | Scope | Columns | States and CHECKs |
|---|---|---|---|
| `ToolConnection` | **Workspace.** No `bookId`, no key to a book row | `tool`, `toolVersion`, `executable` E, `adapterVersion`, `toolListSha256`, `state`, `lastSeenAt`, `lastErrorCode` | FOUND, READY, NEEDS_REVIEW, UNSUPPORTED, OFF. READY needs a tool-list hash. No port, no secret, ever |
| `GameProjectLink` | bookId | `connectionId` (SET NULL), `tool`, `rootPath` E, `rootKey` (keyed hash), `projectFileId`, `engineVersion`, `state` | LINKED, MISSING, MOVED, UNLINKED. Unique live `(workspaceId, rootKey)`: one folder, one book |
| `GameDocument` | bookId, `levelElementId` for a layout | `kind`, `number`, `sha256`, `formatVersion`, `body` E, `createdById` | SPEC or LAYOUT. CHECK: a level only for LAYOUT. Unique `(bookId, kind, levelElementId, number)`, nulls not distinct. Append-only. `levelElementId` has **no foreign key**, as `BibleRelationVersion.relationId` has none: with a cascade, deleting a level would delete the document a run and a receipt name [V] |
| `AgentRun` | bookId | `projectLinkId`, `specDocumentId`, `goal` E, `catalogueVersion`, `loopVersion`, `status`, `stopReason`, `maxMicroUsd`, `costMicroUsd` (BIGINT), `maxCalls`, `maxMinutes`, `failuresInRow`, `requestedById`, `startedAt` (the claim), `heartbeatAt`, `finishedAt` | QUEUED, RUNNING, WAITING_APPROVAL, WAITING_TOOL, STOPPED, DONE, FAILED. CHECK: a reason exactly when STOPPED or FAILED. One live run a project (partial unique). Only a RUNNING or WAITING_TOOL run needs a heartbeat [V] |
| `AgentStep` | bookId, `runId` | `position`, `aiCallId`, `request` E, `answer` E, `stopReason` | Unique `(runId, position)`. Append-only |
| `AgentToolCall` | bookId, `runId`, `stepId` (null for a plan made by code) | `position`, `commandId`, `commandVersion`, `effects` (text list), `args` E, `argsSha256`, `dryRun` E, `stateSha256`, `status`, `errorCode`, `verdict`, `result` E, `checkpointId`, `intendedAt`, `settledAt` | PROPOSED, APPROVED, REFUSED, INTENDED, EXECUTED, FAILED, UNKNOWN, plus **PARTIAL** (new). CHECK: `intendedAt` set from INTENDED on. CHECK: EXECUTED needs a verdict. CHECK: a write that is INTENDED needs a checkpoint |
| `ToolApproval` | bookId, `runId`, `toolCallId` (null for scope RUN) | `scope`, `decision`, `commandSha256`, `stateSha256`, `effects`, `decidedById`, `decidedAt`, `expiresAt`, `usedAt` | APPROVED, REFUSED. Scope CALL: unique per call; `usedAt` is set once, from null (trigger); CHECK: used before it expires. Scope RUN: `effects` is exactly BUILD, no command or state hash, `usedAt` stays null, and it ends with the run. §4 promises BUILD "for one run", and the draft table could not hold that [V] |
| `GameAsset` | bookId, `elementId` (the ASSET entry) | `key`, `assetType`, `budgetClass`, `state`, `version` | DRAFT, LOCKED, RETIRED. Unique `(bookId, key)`. Deleting the ASSET entry must not delete approved versions and receipts: `elementId` SET NULL (that column alone) and the asset RETIRED [V] |
| `GameAssetVersion` | bookId, `assetId` | `number`, `parentId`, `manifest` E, `recipeSha256`, `origin`, `licenceCode`, `aiCallId`, `state`, `checkSetVersion`, `decidedById`, `decidedSha256` | asset-pipeline's eight states. CHECK: APPROVED needs a hash and a person's decision time. One APPROVED an asset (partial unique) |
| `ProjectCheckpoint` | bookId, `projectLinkId`, `runId` | `manifestSha256`, `manifest` E (paths), `vcsKind`, `vcsBase`, `files`, `bytes`, `state`, `verifiedAt`, `rolledBackAt` | WRITING, READY, INCOMPLETE, ROLLED_BACK, PRUNED. READY needs `verifiedAt` |
| `EngineReceipt` | bookId, `projectLinkId`, `toolCallId` | `subject` (ASSET_VERSION, SPEC, LAYOUT), `assetVersionId`, `documentId`, `enginePath` E, `settingsSha256`, `measured` (numbers), `verdict`, `stateSha256`, `rolledBackAt` | CHECK: exactly one subject id. Append-only but for `rolledBackAt` |

`GameDocument` is one table more than was asked for. A run has to name the exact spec it used, and an export snapshot is removed a year after its last use. **[N]** `decidedById` is SET NULL with the account, so **no CHECK may require it**; require `decidedAt`. **[D]** `CLAUDE.md`, 4.2
### 7.2 Locks, claims and jobs
- Order, added **after** today's locks and before audit: `game-project:<linkId>` → `agent-run:<runId>` → the call row. One writer per project. Audit rows last. **[D]**
- No transaction is open while a tool runs. Write INTENDED and commit, run, then settle in a new transaction that names the claim. **[R]** model-layer
- A RUNNING or WAITING_TOOL run whose heartbeat is old ends STOPPED `CLAIM_EXPIRED`. A run waiting for the author is **not** stale: nobody beats for it, and a person may answer tomorrow. The approval expires, not the run. **[V]** Its INTENDED call becomes UNKNOWN. Never "failed".
- A run is a long job in shape. It should **not** join `LONG_JOBS` as it stands: that queue allows two a workspace, and a run that waits for a person gives its slot back anyway. Give it its own queue, `game-runs`, one at a time per project. A new queue ships in two releases (`docs/deployment.md`, "Releasing"). **[N]**
- Only the local app runs these jobs. The hosted app must refuse to start one: it has no editor and no project folder.
### 7.3 What each table trips
| Guard or test | What it will ask |
|---|---|
| `rls-migration-coverage`, `rls-coverage` | The exact policy text. All but `ToolConnection` have a **required** `bookId`, so they are DIRECT and need the RESTRICTIVE `book_scope` policy. `ToolConnection` must hold no key to a book-scoped row |
| `schema-index-coverage` | A workspace-led index, an index for each foreign key, and each list query |
| `encrypted-field-sanitiser-coverage` + `encrypted-fields.ts` | A sanitiser per E column. Paths need a path sanitiser, not the prose one: the prose one would change them |
| `research-egress-index-coverage` | Class per E column. `goal` is author text, so INDEXED. `args`, `answer`, `result` are model or tool text. Paths and manifests are not text. `GameDocument.body` repeats bible text already indexed |
| `archive-coverage` | Each model READ, CARRIED, HELD, LEFT OUT or INTERNAL. Proposal: documents, assets and versions READ; receipts CARRIED; runs, steps, calls, approvals READ as a log; connection and checkpoint LEFT OUT (machine paths) |
| `workspace-deletion` | Every table goes by cascade. **Files do not.** Purging a workspace must also remove its checkpoint and blob folders |
| `find-many-bounded`, `api-route-authorization` (two), `book-writes-ask-writability` | A take on each read; routes under `/api/w/[workspaceSlug]/`; the writability seam first in each write |
| `privacy-sinks`, `sample-book` | Paths, goals, object names and tool errors never reach a log; a sample book starts no run |
| `job-requester-book-scope`, `deleted-workspace-jobs`, `jobs.test`, `book-scope-construction`, `prompt-frame-hash`, `no-module-scope-timers`, `env-example` | The job re-reads member and workspace; its queue is in the release notes; its scope caller is listed; the tool loop has its own frame and pin; no heartbeat timer at module level; new settings listed |

New permission key: `game.run` (OWNER, EDITOR), never a collaborator in v1, because it acts on the owner's own machine. New audit actions carry ids, counts and codes only. **[N]**

## 8. The folder in the author's game project
`local-data-layer.md` has `bible/`, `game/`, `locks/`, `local/`. `asset-pipeline.md` has `assets/` and `blobs/`. Merged:

| Path | Holds | Git |
|---|---|---|
| `<GameProject>/.inkquisitor/project.json` | format version, random project id, book id | yes |
| `…/.gitignore` | written by us: `local/` | yes |
| `…/bible/` | the unzipped Markdown bundle, off by default | yes |
| `…/spec/game-spec.json`, `…/layouts/<levelId>.json`, `…/assets/<assetId>.json` | the canonical file; one a level; one a designed asset | yes |
| `…/text/<language>.json` | text id to translation, later | yes |
| `…/locks/<name>.sha256.json` | hash of each file at our last write or read | yes |
| `…/local/` | logs, previews, plan and job files | **never** |
| `<app data>/projects/<projectId>/blobs/sha256/ab/<hash>` | every asset version, masters included | outside |
| `<app data>/projects/<projectId>/checkpoints/<id>/` | manifests and copied files | outside |

| Choice | Mark |
|---|---|
| `game/` is replaced by `spec/`, `layouts/`, `assets/`. Each has a published schema | [N] |
| Blobs move **out** of the project, to the app's data folder. This settles the two reports. Reason: no 4 GB folder in the author's repository by accident, and `git clean -xdf` cannot delete the only copy | [N] |
| Checkpoints stay outside the project | [R] playtest-vcs |
| Masters in Git LFS is a later, opt-in copy to a folder the author names | [D] asset-pipeline |
| Engine-ready files live where the engine wants them: `Assets/Inkquisitor/` and `Content/Inkquisitor/`. In Git by the project's own rules. Unity's `.meta` files must be committed with them | [D] |
| Default off. Asked at first export. No keys, ports, passwords, user names or absolute paths | [R] local-data-layer |
| Everything in the folder is **untrusted when read back**. A changed file is shown as a change and becomes a proposal | [R] local-data-layer |

Code we put into the author's project (the Unity package, the Unreal plugin) needs its own permissive licence, not BUSL. **[R]** narrative-game-tools

## 9. One worked example
The author writes an ITEM "Grapple Hook", version 4. It opens the level "Drowned Archive". It lies in the entry hall.

**Spec row and link** (validated against §1.2):
<!-- example:spec -->
```json
{"format": "inkquisitor-game-spec", "formatVersion": 1, "bookId": "ckbook0000000000000000001", "language": "en", "detail": "DATA_ONLY", "rows": [{"id": "ckitem0000000000000000001", "kind": "ITEM", "key": "grapple-hook", "name": "Grapple Hook", "status": "SETTLED", "source": {"id": "ckitem0000000000000000001", "version": 4}, "tags": ["ink.kind.item", "ink.rarity.rare", "ink.role.tool"], "fields": {"item_role": "tool", "power": null, "rarity": "rare", "stack_limit": {"n": 1, "unit": "count"}, "shown_name": {"textId": "ckitem0000000000000000001.shown_name", "text": "Grapple Hook"},
"shown_text": null, "weight_kg": {"n": 2.5, "unit": "kilogram"}}}, {"id": "cklevl0000000000000000002", "kind": "LEVEL", "key": "drowned-archive", "name": "Drowned Archive", "status": "IN_PROGRESS", "source": {"id": "cklevl0000000000000000002", "version": 2}, "tags": ["ink.kind.level"], "fields": {"play_minutes": {"n": 12, "unit": "minute"}}}], "links": [{"id": "ckrel00000000000000000001", "type": "leads_to", "from": "cklevl0000000000000000001", "to": "cklevl0000000000000000002", "source": {"id": "ckrel00000000000000000001", "version": 3}, "fields": {"needs": {"any": [{"is": "HAS",
"id": "ckitem0000000000000000001", "atLeast": 1}, {"is": "HAS", "id": "ckabil0000000000000000001", "atLeast": 1}]}}}], "refs": [], "leftOut": [{"what": "DESIGN_TEXT", "count": 3}]}
```

The sample is cut short: a real file holds every row a link names, and every field of the kind. A second check, in code, refuses a link or condition whose id is not in `rows` or `refs`. JSON Schema cannot say that.

**Unity.** The fixed class `InkItem : ScriptableObject` ships in the package. The bridge flattens the row and calls `JsonUtility.FromJsonOverwrite`:

```json
{ "inkId": "ckitem0000000000000000001", "inkKey": "grapple-hook", "sourceVersion": 4, "itemRole": "tool", "rarity": "rare",
  "hasStackLimit": true, "stackLimit": 1, "hasPower": false, "power": 0, "hasWeightKg": true, "weightKg": 2.5,
  "shownNameId": "ckitem0000000000000000001.shown_name", "shownName": "Grapple Hook", "shownTextId": "", "shownText": "", "tags": ["ink.kind.item", "ink.rarity.rare", "ink.role.tool"] }
```
- Asset: `Assets/Inkquisitor/Data/Items/grapple-hook.asset`. The name is fixed at creation. A later rename changes `inkKey`, not the file, so the author's references hold. Find an asset by `inkId`, never by path. A freed slug can be used again by another element, so when the path is taken by another `inkId`, add the end of the new id to the file name. **[V]**
- "If a field of the object is not present in the JSON representation, that field will be left unchanged" ([Unity](https://docs.unity.com/en-us/engine/current/script-reference/unityengine/jsonutility/fromjsonoverwrite)). So every field is written, and `has…` tells empty from zero.
- `Dictionary<>` is not supported by this serialiser in [6.0](https://docs.unity.com/en-us/engine/6000.0/manual/programming-environment/code-reload-serialization/script-serialization/json-serialization) and [6.3](https://docs.unity.com/en-us/engine/6000.3/manual/programming-environment/code-reload-serialization/script-serialization/json-serialization). Newer versions, 6.7 LTS included, [do serialise dictionaries](https://docs.unity.com/en-us/engine/6000.7/manual/programming-environment/code-reload-serialization/script-serialization/dictionaries) when the field is marked; the page does not say if `JsonUtility` does. We support 6.3, so links and conditions stay flat lists. **[V]**

**Unreal.** The row in `/Game/Inkquisitor/Data/DT_InkItems`. The row name is the **id**, never the display name:

```json
[ { "Name": "ckitem0000000000000000001", "InkKey": "grapple-hook", "SourceVersion": 4, "ItemRole": "tool", "Rarity": "rare",
    "HasStackLimit": true, "StackLimit": 1, "HasPower": false, "Power": 0, "HasWeightKg": true, "WeightKg": 2.5,
    "ShownNameId": "ckitem0000000000000000001.shown_name", "ShownName": "Grapple Hook", "ShownTextId": "", "ShownText": "" } ]
```
- "Empty and fill a Data Table from JSON file" ([Epic](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/DataTable)). So the table is ours alone. If it holds a row we did not write, stop with `EDITED_BY_HAND`. On 5.9 there is a gentler way: `DataTableToolset` lists `AddRows`, `SetRows` and `RemoveRows`-style tools (names from the third-party catalogue above), which change our rows and leave the rest. Try it in the spike. **[V]**
- Keep rows flat. Links go to a second table, `DT_InkLinks`. The JSON form of nested lists is not in the docs I read.
- **Column names are the risk.** A struct made in the editor exports raw names such as `Name_30_7B90…`, not the names it shows. Epic staff closed that [report](https://forums.unrealengine.com/t/bug-weird-output-on-json-and-csv-export-on-datatable-from-editor/355225) as "By Design" (2016, version 4.10); a C++ struct does not do it. Staff said the friendly names come back on re-import, but not that a file **written** with friendly names is accepted. So export one table by hand first and copy what it writes, and map the raw names in the read-back. **[V]**

**Layout and grey-box.** One marker block, 1 x 2 x 3 m, at `(2, 0, 3)`, turned +30° about up, and the hook's PICKUP point:
<!-- example:layout -->
```json
{"format": "inkquisitor-level-layout", "formatVersion": 1, "bookId": "ckbook0000000000000000001", "levelId": "cklevl0000000000000000001", "layoutNumber": 1, "specSha256": "0000000000000000000000000000000000000000000000000000000000000000", "frame": "GLTF_METRE_RH_Y_UP_FRONT_Z", "pieces": [{"id": "ckpiece001", "what": {"shape": "BOX"}, "size": [1, 2, 3], "pin": null, "solved": {"position": [2, 0, 3], "rotation": [0, 0.258819, 0, 0.965926], "scale": [1, 1, 1]}}], "markers": [{"id": "ckmark0001", "type": "PICKUP", "elementId": "ckitem0000000000000000001", "relationId": null, "radius": 0.5, "pin": null,
"solved": {"position": [0, 0, 1], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1]}}], "rules": [{"id": "ckrule0001", "rule": "NEAR", "a": "ckmark0001", "b": "ckpiece001", "value": 3, "must": true}], "solver": {"version": "1", "seed": 1, "inputSha256": "0000000000000000000000000000000000000000000000000000000000000000", "state": "SOLVED", "unmet": []}}
```

| Tool | Block position | Quaternion (x, y, z, w) | Turn | Size on the tool's own axes |
|---|---|---|---|---|
| Blender grey-box | `(2, -3, 0)` m | `(0, 0, 0.258819, 0.965926)` | Z +30° | `(1, 3, 2)` m |
| Unity | `(-2, 0, 3)` m | `(0, -0.258819, 0, 0.965926)` | Y −30° | `(1, 2, 3)` m |
| Unreal | `(300, -200, 0)` cm | `(0, 0, -0.258819, 0.965926)` | yaw −30° | `(300, 100, 200)` cm |
| Maya | `(200, 0, 300)` cm | `(0, 0.258819, 0, 0.965926)` | Y +30° | `(100, 200, 300)` cm |

The Blender job builds a box with its origin at the middle of the base, puts it in the collection `INK_Greybox`, and sets the custom properties `ink_id`, `ink_layout_sha256`. A second Blender process opens the result and reports position, turn and size. The receipt stores those numbers. This table is the first fixture for all four adapters.

## 10. What this means for the roadmap
1. **Contract first.** One subphase writes the Zod schemas, the published JSON Schemas, the transform module and the §9 fixtures, with no engine. Exit: the example validates, a planted error fails, and each transform matches the matrix.
2. **Then the fake adapter and the broker**, with every outcome of §6 forced once, UNKNOWN and PARTIAL included. The four tool subphases start only after this.
3. **Before any game template:** number and condition field types, relation snapshot format 2, and the round trip through version, restore, bundle, search and share link.
4. **Freeze the enum order in the first migration** as in §3.1. Moving a kind later is costly, since a relation is owned by the earlier kind.
5. **First wave is 11 kinds**, `ASSET` included. Relation field keys stay at four.
6. **Spec: draft in the kinds phase, frozen at the end of it.** After that, a new member is a new `formatVersion`.
7. **A transform spike on real tools** with the L block, one day a tool, before any level work. It also finds which way each importer faces a mesh.
8. **Ship fixed types on both engines:** Unity classes in the package, Unreal struct assets in the plugin. Take "types compile, then data" out of the Unity plan. Test the Unreal half in the spike.
9. **Database in two migrations:** connection, project link and document first; then run, step, call, approval, checkpoint and receipt, since the last two point at a run or a call. Assets come with the asset phase, and the receipt's asset key with them.
10. **Each phase's hardening subphase** tests: kill the app between INTENDED and the answer; edit a thing by hand between dry run and apply; rename an element; delete an element named in a condition; an empty level; a table with a foreign row.
### Hazards, plainly
- A relation number would be lost from history with no error, and a condition read back as raw text, if the template schema is widened before the snapshot and decode code (§3.2). A wrong sign mirrors a level, and a symmetric test cannot show it.
- `game-spec.json` in a public repository makes unreleased names public. Say so at first export.
- Editor undo does not cover files. Only the checkpoint does. Checkpoints and blobs are **not encrypted on disk**, and deleting a workspace must delete them.
- An approval names a state. If that state was read only in part, `truncated: true` must block every write, not only DESTROY.
### Questions for the owner
1. May `game-spec.json` hold names and player text by default, with design prose off?
2. Is it right that hand edits in an engine never reach the bible, and only come back as pins the author accepts?
3. May author-made kinds stay out of the engines in the first version?
4. Permissive licence for the Unity package and the Unreal plugin: MIT, or another?
5. Runs are for full members only, not co-authors. Agreed?

## 11. Could not verify
- No tool was run. The transform table is proved as arithmetic only (done again, separately, in the second check). The way each engine's importer faces a mesh is open.
- Unreal's JSON for nested lists, and the column names of an editor-made struct: Epic's page shows no JSON example. The Python page read is for 5.8, marked Experimental.
- articy's JSON structure: its help page does not describe it. Arcweave and articy terms were not opened.
- Blender's quaternion order (W first) and the stock cubes' origins are from general knowledge. docs.blender.org refused the page in both checks.
- Unreal struct assets shipped in a plugin: that they load in a later engine version, and that every install sees the same column names.
- Whether opening an Unreal project runs project code the way Unity does. It loads project modules and start-up Python by general knowledge; no page was opened.
- Exact Prisma syntax, migrations and guard results. Nothing was built or run. Partial unique indexes and "nulls not distinct" have to be written in SQL.
- Whether 16 atoms, 3 levels, 2,000 pieces, 1 mm and 0.1° are the right bounds. They are first guesses.
- Whether counsel accepts the field labels and options. They are ours, but the framework-name scan and the trademark review have not seen them.

## Verification
*Second check, 2026-12-28. Sources were opened again. No engine, no migration and no test of the application was run.*

**Held up**
- Both JSON Schemas are valid draft 2020-12, and both examples pass them, before and after the edits here. A planted bad field key and a bare number both fail.
- The transform table: rebuilt from the frames alone, with 500 random turns and scales a tool for Unity, Unreal and Blender. All match. Maya is a plain times 100.
- The relation list, read by script: 16 rows, 81 source and target pairs, and every target is the same kind or a later one. No relation key is declared twice for one pair.
- Licence files opened: LDtk (MIT), Archipelago (MIT), OpenUSD (Tomorrow Open Source Technology License 1.0), Tiled's COPYING (application GPL, `libtiled` BSD-2). None is ported, so no decision rests on them.
- Quotes: Unity's "left unchanged", Epic's "Empty and fill a Data Table from JSON file" and the `Name` key rule (5.8, Experimental), glTF's axes, metres and XYZW.
- Code: `buildRelationSnapshot` drops values that are not strings; relation fields are `text` or `richtext`, at most four; `why_it_matters` is in use; reserved keys and the 32-character bound; one relation of a type per pair; two long jobs a workspace; export snapshots kept 365 days; every guard and test named in §7.3 exists.

**Changed**

| Was | Now |
|---|---|
| `specNumber` inside a file said to be "same bible, same bytes" | Removed from schema, example and engine rows. The number lives in `GameDocument` |
| Schema kept equal to Zod by a test | Generated by Zod's own `z.toJSONSchema()` |
| Relation number "vanishes today" | It would, once the template allows one. Today it is refused |
| Condition type: no word on reading it back | `decodeFieldValue` returns it as raw text; two snapshot schemas refuse it |
| Unreal structs made in each author's project | Shipped in the plugin, like the Unity classes; the toolset is the fallback, and is listed for 5.9 only |
| Editor-made struct names: "one user's report" | Epic staff called it by design |
| `Dictionary<>` "not supported" | True for 6.0 and 6.3. Newer Unity serialises dictionaries |
| Starting an editor counted as `READ` | `BUILD` for Unity, since loading a project runs its code |
| No adapter method for read commands; no way to return a report | `observe` and `Output` added; the block type-checks |
| BUILD approved "for one run", table one approval a call | `scope` CALL or RUN |
| Any run with an old heartbeat expires | Not one that waits for the author |
| Deleting a level or an ASSET entry: silent | Documents, versions and receipts survive it |
| Asset file named by slug, no word on reuse | Looked up by id, with a suffix when the path is taken |
| glTF licence "not opened"; Arcweave "anything else is refused" | CC-BY-4.0; a file with no version is still imported |
| Kind order: only its gain | Its cost for the 60-element interview read, and the test it breaks |

**Not better, but looked at:** built-in Unity dictionaries (too new for 6.3) and Epic's row tools (worth a try, §9). We found no official format that already joins story data to all four tools.
