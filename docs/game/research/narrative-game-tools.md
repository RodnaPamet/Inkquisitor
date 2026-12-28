# Tools between story and game: dialogue, quests, worlds, economy, and checking a branching story

*Researched 2026-12-28. Verified and corrected the same day by a second reader (see "Verification" at the end). A dated record, not maintained.*

Release dates come from each repository's release feed or the npm registry. Star counts are as shown on the page that day. "File read" means the LICENSE file itself was opened. Section 7 was measured: this repository's own engine was run at commit `059862f` on made-up story graphs. No third-party code was run.

## 1. The short answer

- Export **`.ink` source**, not compiled ink JSON, as the main dialogue format. The Unity importer dropped `.json` files in July 2026, and the Unreal one documents only `.ink`. Ink is MIT on every side.
- Use **inkjs** (MIT) inside the app to compile and play what we export. It is the only strong dialogue runtime written for JavaScript.
- Offer **Yarn** second. Its core and Unity plugin are MIT. **Its current Unreal plugin is not.** That licence bans using it to build a competing dialogue tool. The archived MIT one is not for production.
- Everything that is not dialogue goes out as **one canonical JSON file** plus thin adapters: DataTable JSON and String Table CSV for Unreal; JSON plus a small importer, and Localization CSV, for Unity.
- **No ready open-source stand-in for Machinations was found** in JavaScript or TypeScript. Write a small seeded simulator ourselves.
- Checking a story for **unreachable parts, dead ends, traps and a key locked behind its own door** needs no new dependency. **Write it as a short plain graph walk.** The repository's logic engine gives the same answers, but only for shallow stories: it stops after 26 steps on a page and 257 in the worker, and real dialogue is deeper. Use the engine as the test oracle, not as the product's checker (section 7).
- `src/lib/reasoning/reach.ts` is **not** the tool for this. It walks a fixed number of layers and answers only for the last one.
- Keep the present tldraw 3.x canvas for the first game maps. React Flow is the clean way out if tldraw 3.x becomes a problem.

## 2. Dialogue and branching story

| Tool | Licence | Latest | Stars | Class | What we take |
|---|---|---|---|---|---|
| [inkle/ink](https://github.com/inkle/ink) (C#) | MIT ([file read](https://raw.githubusercontent.com/inkle/ink/master/LICENSE.txt)) | [1.2.1, 2026-05-05](https://github.com/inkle/ink/releases.atom) | not seen | PROCESS (optional) | `inklecate` as a second opinion on our export. The format itself |
| [y-lohse/inkjs](https://github.com/y-lohse/inkjs) (TypeScript) | MIT (file read in the npm package) | npm 2.4.1, 2026-12-22 | 696 | DEPEND | Compiler (`inkjs/full`), player, parsed story tree. **Use 2.4.1 or later, not 2.4.0** (see below) |
| [ink-unity-integration](https://github.com/inkle/ink-unity-integration) (C#) | MIT ([file read](https://raw.githubusercontent.com/inkle/ink-unity-integration/master/LICENCE.md)) | [2.0.0, 2026-07-07](https://github.com/inkle/ink-unity-integration/releases.atom) | 733 | PROCESS | The author installs it. We write `.ink` files it compiles. Unity 2022.3 LTS or later |
| [Inkpot](https://github.com/The-Chinese-Room/Inkpot) (C++, Unreal) | MIT ([file read](https://raw.githubusercontent.com/The-Chinese-Room/Inkpot/release/LICENSE)) | 1.42.21; [last commit 2026-11-01](https://github.com/The-Chinese-Room/Inkpot/commits/release.atom) | 292 | PROCESS | The author installs it. Unreal 5.7 or later. Imports `.ink` only |
| [YarnSpinner](https://github.com/YarnSpinnerTool/YarnSpinner) (C#) | MIT ([file read](https://raw.githubusercontent.com/YarnSpinnerTool/YarnSpinner/main/LICENSE.md)) | [3.3.2, 2026-11-26](https://github.com/YarnSpinnerTool/YarnSpinner/releases.atom) | not seen | INSPIRE | The `.yarn` format as an export |
| [ysc, the Yarn command line](https://github.com/YarnSpinnerTool/YarnSpinner-Console) (.NET) | MIT ([file read](https://raw.githubusercontent.com/YarnSpinnerTool/YarnSpinner-Console/main/LICENSE.md)) | [3.3.4, 2026-11-26](https://github.com/YarnSpinnerTool/YarnSpinner-Console/releases.atom) | 31 | PROCESS | Compile check, line tags, recording sheet (CSV or XLSX), node graph (DOT or Mermaid) |
| [YarnSpinner-Unity](https://github.com/YarnSpinnerTool/YarnSpinner-Unity) | MIT ([file read](https://raw.githubusercontent.com/YarnSpinnerTool/YarnSpinner-Unity/main/LICENSE.md)) | [3.3.2, 2026-11-17](https://github.com/YarnSpinnerTool/YarnSpinner-Unity/releases.atom) | 863 | PROCESS | The author installs it |
| [YarnSpinner-UnrealEngine](https://github.com/YarnSpinnerTool/YarnSpinner-UnrealEngine) | **Yarn Spinner Public Licence** ([file read](https://raw.githubusercontent.com/YarnSpinnerTool/YarnSpinner-UnrealEngine/main/LICENSE.md)) | no release; pre-release. Its docs say Unreal 5.7 or later, its README 5.4 or later | 54 | **AVOID** | Nothing. See section 8 |
| [YarnSpinner-Unreal](https://github.com/YarnSpinnerTool/YarnSpinner-Unreal) (the older one) | MIT per its page | archived 2026-03-01, beta | 81 | AVOID | "Do not use this plugin in production" |
| [yarn-bound](https://www.npmjs.com/package/yarn-bound) (JavaScript) | ISC per npm; no licence file in the package | 0.5.5, 2024-11-29 | not seen | AVOID | Wraps bondage.js, stale for two years |
| [yarn-spinner-runner-ts](https://www.npmjs.com/package/yarn-spinner-runner-ts) (TypeScript, Yarn 3) | MIT per npm; **no licence file** | 0.1.5-c, 2025-11-09 | not seen | AVOID | Tiny, names no repository, ships stray temporary files |
| [Twine 2](https://github.com/klembot/twinejs) | GPL-3.0 ([file read](https://raw.githubusercontent.com/klembot/twinejs/develop/LICENSE)) | [2.12.1, 2026-10-07](https://github.com/klembot/twinejs/releases.atom) | 3k | INSPIRE | Nothing copied. Its npm helper `twine-utils` is GPL-3.0 too |
| [Tweego](https://github.com/tmedwards/tweego) (Go) | BSD-2-Clause ([file read](https://raw.githubusercontent.com/tmedwards/tweego/master/LICENSE)) | [2.1.1, 2020-02-25](https://github.com/tmedwards/tweego/releases.atom) | 172 | AVOID | Unreleased for almost seven years |
| [extwee](https://github.com/videlais/extwee) (JavaScript) | MIT (file read in the npm package) | 2.4.3, 2026-11-20 | not seen | DEPEND | Read and write Twee 3 and Twine HTML |
| [Dialogic 2](https://github.com/dialogic-godot/dialogic) (Godot) | MIT ([file read](https://raw.githubusercontent.com/dialogic-godot/dialogic/main/LICENSE)) | [2.0 Alpha 20, 2026-07-21](https://github.com/dialogic-godot/dialogic/releases.atom) | 6.3k | INSPIRE | Godot is not a target. Its timeline editor is worth a look |
| [Ren'Py](https://github.com/renpy/renpy) (Python) | MIT with LGPL parts ([licence page](https://www.renpy.org/doc/html/license.html)) | [8.6.2, 2026-11-27](https://github.com/renpy/renpy/releases.atom) | 7.2k | INSPIRE | A later export for visual novels, if asked for |
| [narrat](https://www.npmjs.com/package/narrat) (TypeScript) | MIT per npm; no licence file in the package | 4.1.18, 2026-09-09 | not seen | INSPIRE | Another text RPG format; no demand shown |
| [inkcheck](https://github.com/chaoz23/inkcheck) (TypeScript) | MIT (file read in the npm package) | 0.7.2, 2026-07-20 | 2 | INSPIRE, or PROCESS | How to explore a story's states within limits and say honestly when it stopped early. It is a command line tool and an MCP server that downloads the official ink compiler, so it could also run as a second opinion |

Facts that change the plan:

- **Unity's ink importer no longer writes `.json`.** Release 2.0.0 compiles `.ink` through a ScriptedImporter ([release notes](https://github.com/inkle/ink-unity-integration/releases.atom)). The game reads the text from the imported asset ([README](https://github.com/inkle/ink-unity-integration/blob/master/README.md)). A compiled ink JSON can still be handed over as a text asset, because the runtime takes the text: `new Story(inkAsset.text)` ([running ink](https://raw.githubusercontent.com/inkle/ink/master/Documentation/RunningYourInk.md)). That is the fallback, not the main path.
- **Inkpot imports `.ink` only.** Its [importer source](https://raw.githubusercontent.com/The-Chinese-Room/Inkpot/release/Source/InkpotEditor/Private/Asset/InkpotStoryAssetFactory.cpp) accepts file names ending in `ink` and nothing else, so a compiled JSON cannot be handed over. It bundles `inklecate`, which needs .NET 5.0, a version long out of support ([README](https://raw.githubusercontent.com/The-Chinese-Room/Inkpot/release/README.md)). Mac support exists but no setup steps are given.
- **The versions line up.** inkjs 2.4.1 writes ink JSON version 21 and reads 18 and up (read in the package). Inkpot's runtime is version 21.
- **Yarn needs .NET to compile.** No maintained JavaScript compiler for Yarn 3 was found, official or not (two searches, and the ten newest repositories of the makers' account). They do keep an Apache-2.0 [Rust version](https://github.com/YarnSpinnerTool/YarnSpinner-Rust), which was not studied. So we can write `.yarn`, but only `ysc` can check it.
- **inkjs 2.4.1 was six days old on the day of research.** Its package names no repository and carries no build proof, though its commit id is recorded. Pin exactly. The diff from 2.4.0 (2026-02-17) was read in the engine files: two lines. Whole-number division and `INT()` now cut towards zero, where 2.4.0 rounded down. So 2.4.0 gives a different answer for negative numbers (`-7 / 2` is -4, now -3), which is how C# divides. Our playback check needs 2.4.1. The minified bundles were not compared line by line.
- **The npm package called `ink` is something else** (React for terminals). Never install it by mistake.

### Proprietary tools: formats only

| Tool | Way in and out | Open pieces | Class |
|---|---|---|---|
| [articy:draft X](https://www.articy.com/en/articydraft/integration/techexports/) | Exports JSON, XML, Excel, Word, Unity, Unreal. No JSON **import** was confirmed | [Unreal importer](https://github.com/ArticySoftware/ArticyXImporterForUnreal), MIT ([file read](https://raw.githubusercontent.com/ArticySoftware/ArticyXImporterForUnreal/master/LICENSE)), 14 stars | INSPIRE. Read its export later, if customers ask |
| [Arcweave](https://docs.arcweave.com/integrations/json) | **Imports and exports JSON.** Export is on the free plan. Import is unclear: the [docs](https://docs.arcweave.com/integrations/json) name Basic, Pro and Team, but the [price page](https://arcweave.com/pricing) lists "Import projects" for Pro and above only. Ids must be version 4 UUIDs. `exportVersion`, when given, must be the number 1 | [Unity 4.0.1, 2026-11-27](https://github.com/arcweave/arcweave-unity-plugin/releases.atom), MIT ([file read](https://raw.githubusercontent.com/arcweave/arcweave-unity-plugin/main/LICENSE)). [Unreal 3.0.0](https://github.com/arcweave/arcweave-unreal-plugin), MIT ([file read](https://raw.githubusercontent.com/arcweave/arcweave-unreal-plugin/main/LICENSE)), Unreal 5.5 or later | A good later adapter: the one commercial tool with a documented import |
| [Chat Mapper](https://www.chatmapper.com/games/) | Imports Twine, articy, Arcweave, CSV, Excel, JSON. Exports Yarn, a canonical JSON, XML for the Unity Dialogue System. It calls some paths experimental | none | INSPIRE |
| [Pixel Crushers Dialogue System](https://assetstore.unity.com/packages/tools/behavior-ai/dialogue-system-for-unity-11672) (paid, Unity) | Reads articy, Arcweave, Chat Mapper, Yarn, Excel per its [forum thread](https://discussions.unity.com/t/released-dialogue-system-for-unity-easy-conversations-quests-and-more/517189). Runs ink through the ink plugin | none | Nothing to build: our ink and Yarn exports reach it |

### Epic's own dialogue plugin

The first draft missed this. The Unreal 5.9 docs list [Common Conversation](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/CommonConversation), "for authoring graph-based conversation trees", and a [ConversationToolset](https://dev.epicgames.com/documentation/unreal-engine/API/PluginIndex/ConversationToolset) that depends on it and sits with the toolsets of Epic's MCP server (`unreal.md`, section 3). Both are marked **Experimental**. No JSON import is documented, and what the toolset can do was not found. Class: PROCESS, to be looked at in the Unreal spike. It ships with the engine, so the author installs nothing. Do not build the first release on it.

## 3. Quests, voice lines, lore, localisation

| Tool | Licence | Latest | Class | Note |
|---|---|---|---|---|
| [FlowGraph](https://github.com/MothCocoon/FlowGraph) (Unreal) | MIT ([file read](https://raw.githubusercontent.com/MothCocoon/FlowGraph/5.x/LICENSE)) | [2.4 for UE 5.7, 5.8, 5.9, 2026-12-13](https://github.com/MothCocoon/FlowGraph/releases.atom); 2.0k stars | PROCESS | The best-kept open quest graph for Unreal. Its graphs are binary assets, so only an editor script could build one |
| [DlgSystem](https://github.com/NotYetGames/DlgSystem) (Unreal) | MIT ([file read](https://raw.githubusercontent.com/NotYetGames/DlgSystem/master/LICENSE.txt)) | [last tagged release v16, 2022-11-20](https://github.com/NotYetGames/DlgSystem/releases.atom), but its page lists UE 5.7 to 5.9; 652 stars | PROCESS | Imports and exports dialogue as JSON. The best Unreal path without .NET |
| [unity-quest-journal](https://github.com/ashblue/unity-quest-journal) | MIT per its page | no date seen; 86 stars, 13 commits | INSPIRE | Quests as ScriptableObjects |
| [papaparse](https://www.npmjs.com/package/papaparse) | MIT (file read) | 5.7.2, 2026-12-14 | DEPEND | Read CSV that comes back from translators |
| [xliff](https://www.npmjs.com/package/xliff) | MIT (file read) | 6.5.3, 2026-10-31 | DEPEND (later) | XLIFF 1.2 and 2.0 both ways |
| [gettext-parser](https://www.npmjs.com/package/gettext-parser) | MIT (file read) | 10.0.4, 2026-12-14 | DEPEND (later) | PO files, with the Unreal warning below |

No open quest file standard was found. A quest in our bible should be our own shape: goal, steps, what it needs, what it gives, how it fails.

**Barks and voice sheets** are a table, not a tool. One row a line: stable id, speaker, situation, text, direction note, length target, take, file name. `ysc extract` makes the same kind of table. Write ours as CSV.

**Lore entries** are bible entries with an unlock rule. They need no library. They go out in the canonical JSON.

**Localisation, by engine:**

- Unity's Localization package reads CSV that has a `Key` or `Id` column and one column a language ([manual](https://docs.unity3d.com/Packages/com.unity.localization@1.5/manual/CSV.html)). Plain "CSV" import **replaces** the contents; "CSV(Merge)" updates only the rows in the file. Our instructions must say Merge.
- It also reads XLIFF 1.2 and 2.0 ([manual](https://docs.unity3d.com/Packages/com.unity.localization@1.5/manual/XLIFF.html)).
- Unreal String Tables read CSV with `Key` and `SourceString`. Extra columns become notes. Quotes are doubled; tabs and line breaks use C-style escapes ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-string-tables-for-text-in-unreal-engine)).
- **Unreal's PO is not ordinary PO.** The id is `msgctxt` as `namespace,key`, there are no gettext plurals, and quotes inside Unreal's own plural forms are escaped twice ([community spec](https://github.com/xabk/unreal-po-spec)). Let Unreal write its own PO. Do not write one for it in the first release.

## 4. World and level

| Tool | Licence | Latest | Stars | Class | What we take |
|---|---|---|---|---|---|
| [LDtk](https://github.com/deepnight/ldtk) (Haxe) | MIT ([file read](https://raw.githubusercontent.com/deepnight/ldtk/master/LICENSE)) | [1.5.3, 2024-01-15](https://github.com/deepnight/ldtk/releases.atom); [only build fixes in 2026](https://github.com/deepnight/ldtk/commits/master.atom) | 5.2k | INSPIRE | Its [JSON schema](https://ldtk.io/json/) as a 2D export. The format changes with each app update |
| [LDtkToUnity](https://github.com/Cammin/LDtkToUnity) | MIT ([file read](https://raw.githubusercontent.com/Cammin/LDtkToUnity/master/LICENSE.md)) | [6.12.5, 2026-11-27](https://github.com/Cammin/LDtkToUnity/releases.atom) | 431 | PROCESS | The author installs it. **No Unreal importer for LDtk was found** |
| [Tiled](https://github.com/mapeditor/tiled) (C++) | App GPL, its library BSD-2 ([COPYING read](https://raw.githubusercontent.com/mapeditor/tiled/master/COPYING)) | [1.12.2, 2026-05-27](https://www.mapeditor.org/) | 13.2k | PROCESS | Write its [JSON map format](https://doc.mapeditor.org/en/stable/reference/json-map-format/): documented, with object layers and custom properties |
| [SuperTiled2Unity](https://github.com/Seanba/SuperTiled2Unity) | MIT ([file read](https://raw.githubusercontent.com/Seanba/SuperTiled2Unity/master/LICENSE)) | [2.3.0, 2025-04-29](https://github.com/Seanba/SuperTiled2Unity/releases.atom) | 789 | PROCESS | The author installs it |
| [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) | MIT, plus a clause that maps you make are yours, sale included ([file read](https://raw.githubusercontent.com/Azgaar/Fantasy-Map-Generator/master/LICENSE)) | [1.164.0, 2026-12-26](https://github.com/Azgaar/Fantasy-Map-Generator/releases.atom) | 6.3k | PROCESS, then maybe PORT | Import a world the author made there: states, towns, cultures. Lively, with several releases a month, so pin what we read |
| Watabou's generators ([One Page Dungeon](https://watabou.itch.io/one-page-dungeon)) | No source licence found | not dated | n/a | INSPIRE | Read its JSON export as a file the author brings. Images may be used commercially, per a search extract of the page. The page itself refused our fetch |
| [WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) (C#) | MIT for the code. **"Provided image samples and tiles are not part of"** it ([file read](https://raw.githubusercontent.com/mxgmn/WaveFunctionCollapse/master/LICENSE)) | [last commit 2026-03-22](https://github.com/mxgmn/WaveFunctionCollapse/commits/master.atom) | 25.7k | INSPIRE | The idea. Never take its sample tiles |
| [wavefunctioncollapse](https://www.npmjs.com/package/wavefunctioncollapse) (JavaScript) | MIT (file read) | 2.1.0, 2021-03-27 | not seen | PORT, only if needed | Small, finished |
| [Edgar-DotNet](https://github.com/OndrejNepozitek/Edgar-DotNet) (C#) | MIT ([file read](https://raw.githubusercontent.com/OndrejNepozitek/Edgar-DotNet/master/LICENSE)) | [2.0.0-alpha.1, 2020-11-04](https://github.com/OndrejNepozitek/Edgar-DotNet/releases.atom); [last commit 2021-01](https://github.com/OndrejNepozitek/Edgar-DotNet/commits/master.atom) | 361 | INSPIRE | Its split is right: the **room graph is the design**, the layout is the engine's job |
| [Edgar-Unity](https://github.com/OndrejNepozitek/Edgar-Unity) | **Contradicts itself**: marked MIT, README says it "cannot be redistributed or resold" | 2.0.0-alpha.5; 921 stars | n/a | AVOID to bundle | The author may install it |
| [rot-js](https://www.npmjs.com/package/rot-js) | BSD-3-Clause (file read) | 2.2.1, 2024-11-13 | not seen | INSPIRE | Dungeon and field-of-view routines |
| [honeycomb-grid](https://www.npmjs.com/package/honeycomb-grid) | MIT (file read) | 4.1.5, 2023-11-20 | not seen | DEPEND, only if hexes come | Hex maths |
| Dungeon Alchemist (paid) | Proprietary | n/a | n/a | AVOID | Exports pictures and video per its [Steam FAQ](https://steamcommunity.com/app/1588530/discussions/0/4631482382562711649). Nothing for an engine |

The bible should hold a **level graph**: levels, exits, what each exit needs, what is found where. Section 7 can check that graph. Geometry belongs to Blender, Maya and the engines, not to the bible.

## 5. Game design documents and planning

| Tool | Licence | Class | Note |
|---|---|---|---|
| [kosinaz GDD template](https://github.com/kosinaz/game-design-document-template-for-beginners) | MIT per its page | INSPIRE | A checklist of headings to compare ours with |
| [saeidzebardast/game-design-document](https://awesome.ecosyste.ms/projects/github.com%2Fsaeidzebardast%2Fgame-design-document) | MIT per an index | INSPIRE | Same |
| [r-lyeh/gamebook](https://awesome.ecosyste.ms/projects/github.com%2Fr-lyeh%2Fgamebook) | CC0 per an index; licence file not found at the guessed path | INSPIRE | Same |
| [HacknPlan](https://hacknplan.com/docs/developers/api-introduction) | Proprietary service | PROCESS (later) | REST API, version v0, still called beta. It covers projects, work items and design elements. A cloud service, so off by default in a local app |

Do not port a template. Rule 7 wants our own question and field wording, and headings alone are not worth an attribution. The design document should be a **printed view of the bible**, made by the exporter that already exists, never a second document to keep in step.

## 6. Economy and balance

| Tool | Licence | State | Class | Note |
|---|---|---|---|---|
| [Machinations.io](https://machinations.gitbook.io/docs/getting-started/framework-basics) | Proprietary service | live | INSPIRE | The idea of pools, sources, drains, converters and gates. Not its name, shapes or templates |
| [MM-Lib (Micro-Machinations)](https://github.com/vrozen/MM-Lib) (C++) | BSD-3-Clause per README; no file at the guessed path | last changelog entry April 2014; 33 stars | INSPIRE | A precise written meaning for the same idea |
| [abarbu/machinations](https://github.com/abarbu/machinations) (Haskell) | **no licence shown** | 43 commits, 1 star | AVOID | No licence means no right to copy |
| "Machinations.js", "mgm" | none | **not found** on npm or in search. The nearest is `mx2json` 1.0.1 (2019), which reads a Google document. `game-dimension-fit.md` also names rachinations (Ruby, MIT, abandoned since 2015) | none | Do not plan on them |
| [@manticorp/ultraloot](https://www.npmjs.com/package/@manticorp/ultraloot) (TypeScript) | MIT (file read) | 0.3.0, 2024-10-29 | INSPIRE | Nested loot tables. About a hundred lines to write ourselves |
| [pure-rand](https://www.npmjs.com/package/pure-rand) | MIT (file read) | 8.4.2, 2026-07-10 | DEPEND | Seeded random numbers. The repository has several copies of `mulberry32`, in tests and in evaluation code under `src/lib` (such as `prose-checks/usefulness/sample.ts`); no product path uses one. Copying ten lines of our own is the other choice |

**Build it ourselves**, as a pure module beside the logic engine:

- Nodes: pool (with a cap and a start), source, drain, converter, gate (by weight or by chance). Edges carry a whole-number rate. Time is a step count.
- A run is a function of (graph, seed, steps). Many runs use seeds 1..N. Answers are the middle value and a spread (5th and 95th percentile), never one average.
- Whole-number arithmetic inside. Work is counted and capped, in the worker, with "stopped early" said in words.
- Loot tables: compute exact chances by arithmetic. Simulate only streaks and "how many tries until".
- First checks: a resource with no source; one with no drain (it piles up for ever); a converter that can never run; a price no run can pay; a pool that hits its cap in most runs.
- **It needs number fields.** The bible has only a 1 to 5 scale today, no amounts and no numbers on a relation (`game-dimension-fit.md`, section 3). That subphase comes first.
- Rule 6: a graph with no rates reads "not assessed", never "balanced".

## 7. Checking a branching story with what this repository has

### `reach.ts` is the wrong shape

`reach(sources, layers, cap)` walks a fixed list of layers. Its answer holds **only the nodes of the last layer**. A story graph has loops and no fixed depth. The file is also pinned byte for byte by a test, so it must not be edited. Use it for fixed-depth questions, such as "which quests touch this character two steps away".

### The logic engine gives the right answers, to a limited depth

`src/lib/tensor-logic` takes relations of one or two columns, and has a built-in closure (walk any number of steps), negation, a witness path, and four answers: TRUE, FALSE, NOT_FOUND, UNKNOWN. Give it `Start(n)`, `Node(n)`, `End(n)`, `Edge(a,b)` and `Back(b,a)` (the same edges reversed), all CLOSED.

| Question | Rule, in words | What the author reads |
|---|---|---|
| Can the player get here? | the start, or any node the closure of `Edge` reaches from it | the path, step by step |
| Unreachable | a node with no reached fact | "Nothing leads here" |
| Dead end | reached, no way out, not marked as an ending | "The story stops here and is not marked as an ending" |
| Trap | reached, but the closure of `Back` from every ending never comes to it | "From here no ending can be reached" (catches loops with no exit) |

Measured, with those rules:

| Input | Path | Result |
|---|---|---|
| 8 nodes with a two-node loop, an unmarked stop and an orphan | request | orphan, stop and loop all found, right paths; 987 work units |
| Straight chain of 26 nodes | request | complete |
| Straight chain of **27** nodes | request | **UNKNOWN** for the tail (`FIXPOINT_ROUNDS`) |
| Straight chain of 257 nodes | job | complete |
| Straight chain of **300** nodes | job | 43 nodes UNKNOWN |
| 2,000 nodes, 5,996 edges, random | request and job | complete; 468,041 work units, about 0.1 s |

The verifier ran these again with its own program: same limits (26 and 257), same findings on the small graph. The random graph was a different one and cost 497,938 units.

**Depth is the real limit, and folding does not cure it.** The first draft said to fold every run of nodes with one way in and one way out into one edge. That helps with plain chains only. Dialogue is mostly choices that join up again, and hubs the player can go back to. Measured by the verifier:

| Input, nothing folded | Page | Worker |
|---|---|---|
| Two choices that rejoin, one after another | complete at 12, UNKNOWN at 13 | complete at 128, UNKNOWN at 129 |
| A line of 27 (page) or 300 (worker) nodes, each with a way back to the start (**nothing here can be folded**) | UNKNOWN | 43 nodes UNKNOWN |

So a middling game would read "not fully checked" for ever. Raising the caps edits the engine and moves its pinned version hash.

**Recommended instead: a plain walk in our own code.** Mark everything reached from the start, then everything that can reach an ending by walking the edges backwards, and read the four answers off those two sets. Keep the step each node was reached by, for the path. It is about forty lines, its work grows in step with the graph, and it has no depth limit. The verifier wrote one and compared it with the engine on 500 small random graphs: 3,357 findings, no disagreement. A chain of 100,000 nodes took about 0.2 s. `game-dimension-fit.md` (section 6) reached the same answer from another side.

Keep the engine for what it is good at: a test that holds the walk equal to it on small seeded graphs. Past any cap of our own, say "not fully checked". Never say "no problems".

### "Needs all of these"

The plain rule "a quest opens when no need of it is unmet" puts a NOT inside a loop. The engine **refuses** it (`UNSTRATIFIED_NEGATION`, confirmed twice).

**Recommended: the same plain approach.** Start with nothing, open every goal whose condition holds, add what it gives, repeat until nothing changes. This covers all of, any of and "at least N", and always ends. It assumes nothing is used up: a key spent on one of two doors needs state exploration (below), so word the result "possible".

For the engine, as the test oracle, use small gates:

- `Free(f)`: true from the start.
- `Way(f, g)`: f can be had through g. Several ways mean **or**.
- `InA(g, a)`, `InB(g, b)`: gate g needs both. Three needs are two gates.
- `Can(f)` follows by three positive rules. `Never(f)` is a fact with no `Can`.

This compiled and ran. A vault that needs a key, where the key lies in the vault, came back `Never` for both. A door needing a lamp and a rope came back `Can`. One node is one goal, so this suits quests, keys, items, abilities and levels. The verifier rebuilt both cases and got the same answers. The round limit above applies here too.

### What a graph check cannot say

- It ignores conditions. "Unreachable" and "trap" are certain. "Reachable" only means **possible**. Word them so.
- A menu whose every choice has a condition, with no fallback, can still lock the player. Flag that by its own plain rule.
- Order and counters (`gold >= 10`) are not in the graph. For those, explore real states: play the compiled story with inkjs in the worker, save the state at each choice, skip states already seen, and stop at a limit on states and depth. Report "every state seen" or "stopped at N". inkcheck works this way and is worth studying.
- An ink divert whose target is a variable cannot be read from the file ([ink JSON format](https://raw.githubusercontent.com/inkle/ink/master/Documentation/ink_JSON_runtime_format.md)). For ink the author **imports**, mark that knot as not fully read, and give every finding that rests on it as "not fully checked". (The engine has this built in, as EXTRACTED relations with coverage.)
- The ink compiler already warns of an "apparent loose end" ([ink guide](https://raw.githubusercontent.com/inkle/ink/master/Documentation/WritingWithInk.md)). Show its warnings beside ours.

Run our checks on **our own graph**, not on compiled ink. Then every finding names a bible entry and links to it.

## 8. The licence points that bite

**Yarn Spinner Public Licence (current Unreal plugin).** Section 3.2(a): "You may not use the Software, in whole or in part, to create, develop, distribute, or offer a Competing Product." A competing product is one "whose primary purpose is enabling third parties to create" dialogue systems, narrative editors, interactive fiction tools, or Yarn compilers and runtimes. Ours is a tool for making narrative, so we should assume it could be called one, though "primary purpose" leaves room to argue. Section 3.3(a) bans using it to train or improve AI systems, and scraping, extracting or reproducing it for "AI code-generation tools or services". Section 3.3(b) **does allow** AI tools to help make games that use it, to help write Yarn scripts and to learn how it works, if reasonable steps keep its source out of AI training. Section 3.4 bans handing out the unmodified plugin by itself. So the ban on builder sessions reading its source is **our own cautious rule, not a sentence of the licence**: we are not making a game with it. Never copy it, never bundle it, never have a builder session read its source, and do not test against it without counsel. Its docs also say not to ship a game with it yet ([docs](https://yarnspinner.dev/docs/unreal/)). Writing `.yarn` text is a separate matter, since the compiler and format come from the MIT core. Counsel should confirm that reading.

**tldraw.** The two licence texts differ.

| | 3.15.6, the version pinned here ([file read](https://raw.githubusercontent.com/tldraw/tldraw/v3.15.6/LICENSE.md)) | main, 5.7.0 on npm ([file read](https://raw.githubusercontent.com/tldraw/tldraw/main/LICENSE.md)) |
|---|---|---|
| Commercial use | "Use the Software in your commercial or non-commercial projects" | "Not to use the Software in Production Environments" without a trial or paid licence |
| Shipping it inside an app | allowed "only as part of another application", with a verbatim copy of the licence | same idea, under a key |
| Watermark | must stay, or buy a licence | the key decides. The text also lets the program detect where it runs and send usage data to tldraw |

Two points for a desktop app. The npm package's own `LICENSE.md` is **only a link to the main branch**, which now holds the stricter text. So an installer must carry the 3.15.6 text itself, saved in the repository. The watermark's one tracking request (owner decision D20) is **not** a problem if the app is served from `http://localhost`, as `desktop-shell.md` plans. The first draft said it would leave from a local program. The 3.15.6 source (`LicenseManager`, read in the npm package) sends it only on an `https:` or `vscode-webview:` page whose host is not `localhost`. It would come back under a scheme such as `https://something.localhost`. So: keep the `http://localhost` origin, take the address out of the desktop build's CSP, and add a test that no request leaves. The watermark itself still shows, and clicking it opens tldraw.dev.

**React Flow.** MIT ([file read](https://raw.githubusercontent.com/xyflow/xyflow/main/LICENSE)). `@xyflow/react` 13.1.0, 2026-12-10. MIT asks for no logo, but the makers ask that only Pro subscribers remove theirs ([page](https://reactflow.dev/learn/troubleshooting/remove-attribution)). Leave it showing.

**elkjs** is EPL-2.0 or GPL-3.0-or-later. D18 already keeps it out. `@dagrejs/dagre` stays (3.1.5 on npm, `^3.1.3` here).

**Code we put into the author's project.** An importer script written into a Unity or Unreal project becomes part of the author's game. If it carries BUSL-1.1, the author's game carries it. Those files need their own permissive licence.

## 9. Canvas: tldraw or React Flow

| | tldraw 3.15.6 | @xyflow/react 13.1.0 |
|---|---|---|
| Licence | custom, watermark | MIT |
| Life | 3.x is an old line: 3.15.5 in 2025-09, 3.15.6 in 2026-02. The product is at 5.7. On 2026-05-13 tldraw patched every 4.x line and **not** 3.x | active, but 13.0 is six weeks old |
| Known burden | TipTap forced by an override because of a security notice (D20). tldraw itself has published no security notice | none known here |
| Already built here | shapes, exact round trip, autosave with a version lock, history, diff, list view for keyboards, worker layout, bundle budget | nothing |
| Ports on a node, live graph data | hand made | built in |

**Recommendation: keep tldraw for the first game maps** (quest map, level graph, core loop). This agrees with `game-dimension-fit.md`, section 11, item 7. The rows are the truth and the canvas is a view, so a swap later is a new view, not a migration. The owner's reference roadmap names React Flow. That choice made sense for a new app and costs a rewrite in this one.

Choose React Flow instead if any of these is true: the owner will not ship a watermark in a paid desktop app; a security notice lands in tldraw 3.x with no fix; or the economy screen needs live numbers on ports, which tldraw makes hard. The May 2026 patches fixed a menu on touch screens and a wrong licence message, not security, but they show that 3.x no longer gets routine fixes. If React Flow comes, it **replaces** tldraw. Do not ship both.

## 10. What the bible exports

**One canonical file first.** This is the same file `game-dimension-fit.md` calls `GAME_SPEC_JSON`; the roadmap must pick one name. `story-game.json`: format version, stable ids, and one list each for characters, factions, places, items, quests, levels, dialogue, lines, lore, resources and variables. Publish a JSON Schema beside it. Every adapter is a pure function of this file. No adapter reads the database.

| Order | Export | Who reads it with no work of ours | Watch out for |
|---|---|---|---|
| 1 | Canonical JSON and its schema | our own importers, and any studio script | version it from day one |
| 2 | `.ink`, one file a scene, one that includes them | Unity through the ink package; Unreal through Inkpot | escape the author's text (section 11) |
| 3 | Unreal DataTable JSON, one a kind | the import dialog, or `fill_data_table_from_json_file` in [editor Python](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/DataTableFunctionLibrary) | a row struct must exist first ([docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/data-driven-gameplay-elements-in-unreal-engine)), so we write a header file too. **A project made without C++ cannot compile it.** There, make the struct in the editor by hand or through Epic's `UserDefinedStructToolset` (`unreal.md`), untested. Filling **empties the table first** |
| 4 | Unreal String Table CSV | String Table import | loose CSV files are not packed with the game unless a project setting is changed |
| 5 | Unity Localization CSV | the Localization package | tell the author to use Merge: plain CSV replaces what is there |
| 6 | Unity JSON plus one importer script and its data classes | nothing built in reads JSON into assets. `JsonUtility.FromJsonOverwrite` fills a ScriptableObject ([docs](https://docs.unity.com/en-us/engine/current/script-reference/unityengine/jsonutility/fromjsonoverwrite)) | write fields as lists, not dictionaries, to suit Unity's serializer |
| 7 | Voice and bark sheet, CSV | people, and studios | spreadsheet formulas (section 11) |
| 8 | `.yarn` with `#line:` ids | Unity through Yarn Spinner | checked only when `ysc` is installed; otherwise say "not checked" |
| 9 | Twee 3 (extwee) | Twine, for a paper playtest | drop the effects ink has and Twine does not, and list them |
| 10 | Arcweave JSON; Tiled JSON | Arcweave; Tiled and 2D importers | only on demand |

Prefer DataTable **JSON** over CSV for rows that hold lists. Lists inside CSV cells need Unreal's own text form.

**Ids are the contract.** Every row and line carries a stable id made once and never from the text. A renamed character keeps its id, so the engine updates a row in place. A reworded line keeps its id, so its translation and recording are marked old, not lost.

**One way out, one narrow way back.** Engines may send back ids and states ("line recorded", "row missing"). They must not write the bible. A change made in the engine comes back as a proposal the author accepts (rule 1).

**D3 meets dialogue.** The AI does not write manuscript prose. Game dialogue and barks are the author's prose too. The safe default: the app exports only lines the author typed, and leaves a named blank for each missing line ("bark: guard sees fire, 6 words or fewer"). Loosening this is the owner's decision.

## 11. Hazards

1. **Author text can become code.** In ink these mean something anywhere in a line: `{`, `}`, `|`, `#`, `\`, `->`, `<-`, `<>`, `//`, `/*`, and `[` `]` inside a choice. These mean something at the start of a line: `*`, `+`, `-`, `=`, `~`, `TODO:`, `INCLUDE`, `EXTERNAL`, `VAR`, `CONST`, `LIST` (read in the inkjs parser). Comments are removed **before** the text is parsed, so `http://` in a line loses its end, and a backslash in front does not save it. Put it between the slashes: `/\/` (from reading the parser, not run). Ink also trims and joins spaces. Escape every line, then compile, play, and compare the text that comes out with the text that went in. Test it with hostile lines.
2. **`INCLUDE` reads files.** inkjs asks a file handler for each included file. With no handler it throws, which is safe. Never use the package's `PosixFileHandler`, which reads the disk. Use one that serves only our own in-memory files and refuses every other name.
3. **CSV can run formulas.** A cell starting with `=`, `+`, `-` or `@` may run in a spreadsheet. Guard the sheets meant for people (papaparse has an `escapeFormulae` option for this). Do not alter the files meant for engines.
4. **Imported stories are hostile input.** An imported ink, Twee or Arcweave file is untrusted text to the model and may loop for ever. Play it only in the worker, with a limit on turns and time.
5. **Overwriting an author's work in the engine.** A filled DataTable loses hand edits. Export to a folder and tables that only we own, and show the difference before writing.
6. **Yarn on Unreal has no safe route today.** The old plugin is archived, the new one is pre-release and restricted. Offer ink or DlgSystem JSON there, and watch Epic's own Common Conversation.
7. **.NET on the author's machine.** Inkpot, `ysc` and `inklecate` need it. Our app must not. Detect it, never install it silently.
8. **LDtk moves slowly.** No feature release since January 2024. Do not build the level model on its format.
9. **UNKNOWN shown as fine.** The checker must never turn "stopped early" into a green tick.
10. **Single-keeper packages.** Several small npm tools here have a handful of stars. Write the hundred lines instead.

## 12. What this means for the roadmap

1. Make the **canonical file and its schema** a subphase of its own, before any engine work. Every engine subphase reads that file.
2. Put **number fields and stored conditions** (all of, any of) before quests, economy and checks. All three need them.
3. Build a **structure check** subphase: a pure module of our own (two graph walks for the four questions, and the open-until-nothing-changes loop for needs), "not fully checked" in words, results linked to entries. The logic engine is its oracle in tests, on small graphs. Drop chain folding. No new dependency and no model call.
4. Build **ink export with inkjs** next: escape, compile, play back, compare. Goldens for ten small stories. Pin inkjs exactly, at 2.4.1 or later, and credit it.
5. Add **state exploration** after that, in the worker, with limits. It covers counters and order.
6. Write the **Unreal pack** (header, DataTable JSON, String Table CSV, editor Python) and the **Unity pack** (data classes, importer, JSON, Localization CSV) as two subphases. Each ends with a real import in the real engine, not a file comparison.
7. Let the Unreal spike look at Common Conversation and its toolset for an hour before the Unreal pack is fixed.
8. Keep **Yarn, Twee, Arcweave and Tiled** in one later "more formats" subphase, each behind a real request.
9. Give the **economy simulator** its own subphase, written here, with seeds, counted work and spreads.
10. Hardening subphases should hold: hostile text round trips; unknown never shown as complete; ids stable through rename and reword; a second export of an unchanged bible is byte for byte the same; no engine file outside our folder touched.
11. Do not adopt React Flow because the reference roadmap names it. Record the three triggers in section 9 as an owner decision.
12. Save the tldraw 3.15.6 licence text in the repository before the first installer is built.
13. Add a rule to the builder prompts: **never open the YarnSpinner-UnrealEngine source.**

### Questions for the owner

- Does D3 cover game dialogue and barks? Recommended: yes. The app exports the author's lines and named blanks only.
- Ink first and Yarn later, or both at once? Recommended: ink first.
- Which licence for the scripts we write into the author's project? Recommended: MIT, or no conditions at all.
- Is the tldraw watermark, with its link to tldraw.dev, acceptable in a desktop app sold as local? (Its tracking request does not fire from `http://localhost`.)
- One name for the canonical file: `story-game.json` or `GAME_SPEC_JSON`?
- Is a second write-back path ever wanted, from engine to bible? Recommended: proposals only.

## 13. Could not verify

- Watabou's terms at the source: itch.io refused the fetch. The wording here is a search extract. No licence for the generators' source was found.
- Machinations' terms of service and export format. Dungeon Alchemist's commercial terms.
- Whether articy:draft X can import JSON. Its export page does not say.
- Licence files not opened: MM-Lib (its README carries the BSD-3-Clause notice), unity-quest-journal, the three design document templates, abarbu/machinations. No licence statement was seen for the [Twine format specifications](https://github.com/iftechfoundation/twine-specs).
- Whether `ysc` ships ready-to-run programs that need no .NET install, and which .NET version it needs. Its string table columns.
- How well Inkpot works on a Mac.
- Whether Arcweave's free plan can import JSON: its two pages disagree.
- What Epic's ConversationToolset can do, and whether Common Conversation can be filled by script.
- Making a data table's struct in a project without C++, through Epic's toolset.
- The exact DataTable JSON for nested structs. Forum advice is to export one from the editor and copy its shape. Do that for each supported Unreal version.
- Whether HacknPlan's API covers its design model in full.
- Any live import into Unity or Unreal. No engine was available, so every import claim rests on the makers' documentation.
- inkjs was read, not run. Its compile results on our own output are untested.
- An open-source Unreal importer for LDtk was not found in two searches. One may exist.

## Verification

Second pass, 2026-12-28, by a separate reader who tried to refute the report. No third-party tool named here was run. Twenty npm packages were unpacked and read. This repository's engine was run on graphs written for the purpose.

**Opened again and held up**

- LICENSE files: ink, inkjs, ink-unity-integration, Inkpot, YarnSpinner core, Unity and console, the Yarn Unreal licence, both tldraw texts, xyflow, extwee, papaparse, xliff, gettext-parser, pure-rand, wavefunctioncollapse, rot-js, honeycomb-grid, ultraloot, inkcheck, FlowGraph, DlgSystem, LDtk, LDtkToUnity, Tiled's COPYING, Azgaar, WaveFunctionCollapse, Edgar (both), Arcweave's Unity and Unreal plugins.
- Every npm version and date in the tables. Release dates of ink, ink-unity-integration, the three MIT Yarn repositories, FlowGraph, DlgSystem, LDtk and Azgaar. Inkpot's last commit.
- Unity's importer dropping `.json`, and 2022.3 LTS as its minimum. Unity CSV against CSV(Merge). Unreal String Table CSV and its packing warning. `fill_data_table_from_json_file` empties first. `FromJsonOverwrite` on a ScriptableObject. Arcweave's ids and `exportVersion`.
- ink JSON version 21 and minimum 18 in inkjs. No licence file in narrat, yarn-spinner-runner-ts, or yarn-bound.
- `reach.ts` answers for the last layer only and is pinned by hash. The engine's 26 and 257 step limits, the refusal of the negated form, and both gate examples.
- No JavaScript stand-in for Machinations and no Unreal importer for LDtk, after a fresh search for each.

**Changed**

| Was | Now |
|---|---|
| Build the story check on the logic engine and fold chains to get round its depth | Folding does not help hubs or rejoining choices. Write a plain graph walk; keep the engine as the test oracle |
| tldraw's tracking request would leave from the desktop app | Not from `http://localhost`. Its source sends it only from other hosts over `https:` or `vscode-webview:` |
| The Yarn Unreal licence simply bans AI use | It bans training and scraping, and allows AI help for games that use it. Not reading the source is our own rule |
| No word of an official Unreal option | Epic's Common Conversation and ConversationToolset, both Experimental |
| Inkpot "documents" `.ink` only | Its importer source refuses anything else |
| Read the inkjs 2.4.1 diff first | Read: whole-number division changed, so 2.4.0 must not be used |
| Arcweave imports JSON on the free plan | Its docs and price page disagree |
| `mulberry32` lives in test helpers only | Evaluation code under `src/lib` has copies too |
| Unreal PO escapes all quotes twice | Only inside its plural forms |
| Eleven or so ink marks to escape | The fuller list, comments included |
| A header file is enough for data tables | Not in a project without C++ |
| wavefunctioncollapse dated 2022-06 | Released 2021-03-27 |
| The bible has no number at all | It has a 1 to 5 scale |
| The canonical file has one name | Two reports use two names |

**Not opened again:** Twine, Tweego, Dialogic, Ren'Py, SuperTiled2Unity, articy's importer, Chat Mapper, Pixel Crushers, HacknPlan, Dungeon Alchemist, Watabou, the design document templates, and the star counts of anything not named above. No decision rests on them.
