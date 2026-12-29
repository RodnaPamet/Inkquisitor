# Tools for reading shipped games, engine by engine
*Researched and adversarially checked 2026-12-28 (see "Verification" at the end). A dated record, not maintained.*

Scope: tools beyond REA that read a built game. What we want is **data and structure** (item stats, curves, level graphs, dialogue, quests). We do not want art. REA itself is covered in `rea.md`.

"Licence file opened" means the LICENSE file or a package's own licence file was read, not only a badge. Star counts are as shown on 2026-12-28. This is not legal advice. Points for counsel are marked **[COUNSEL]**.

## 1. The short answer

- **REA cannot do this part.** It names the engine for Unity, Godot, Unreal and GameMaker, and lists files inside Unity bundles and Godot packs. For Unreal it only looks at `Content/Paks` paths or an IoStore header and calls the result "inferred"; for GameMaker it only sees the file header (`dist/domain/desktopApplicationProjection.js`). It has no detector for Ren'Py, RPG Maker, Bethesda or Source 2. It opens no Unreal container, decodes no objects and decrypts nothing ([package `rea-agents` 7.2.0](https://www.npmjs.com/package/rea-agents), `skills/reverse-engineer-anything/references/native-and-artifacts.md`: "No decryption, Godot resource decoding, GDScript decompilation", "No decryption or SerializedFile object decoding"). A second layer of engine readers is needed.
- **Permissive libraries exist for the data layer of the big engines.** Unreal: CUE4Parse (Apache-2.0), UAssetAPI (MIT), repak (MIT or Apache-2.0). Unity: AssetsTools.NET (MIT), LibCpp2IL (MIT). Godot: gdsdecomp (MIT). Source 2: ValveResourceFormat (MIT). Four of the five largest are .NET, so a small **.NET sidecar process** is the natural shape.
- **GPL tools** (AssetRipper, FModel, UndertaleModTool, Mutagen, Spriggit, unrpa) can only be separate programs the user installs. No code from them.
- **Start with plain files.** Many games ship readable data: RPG Maker MV/MZ JSON, Paradox script, Factorio's own JSON dump, Ren'Py `.rpy`. That needs no reverse engineering tool, little legal risk and gives the best design data.
- **Encryption is a hard stop.** AES-encrypted Unreal paks, encrypted Godot packs, UnityCN bundles and RPG Maker encrypted archives are refused. No key field in the product. No key search. No memory dumping.
- **Decompiling code to learn a game's design is not clearly allowed in the EU.** The decompilation exception is for interoperability only (section 6). Reading data files is a different and weaker risk. The roadmap should put code decompilation behind "my own game, or I have permission".
- **"Permissive" on the label is not permissive in the package.** Found by opening the packages (section 5): CUE4Parse's required dependency OodleSharp has no stated origin; the open Oodle decoder family comes from GPL-3.0 code; CUE4Parse contains code that downloads an AES key list; the UAssetAPI package carries its own pak reader with a key input and a decryptor for one game; UnityPy brings FMOD binaries and GPL code; Unity's own tool forbids competitive analysis. **So do not ship the CUE4Parse or UAssetAPI NuGet packages as they are. Build trimmed copies from source.**

## 2. Tools by engine

### 2.1 Unreal Engine 4 and 5

| Tool | Licence (file opened) | Latest | Language, platforms | Data it gives | Class |
|---|---|---|---|---|---|
| [CUE4Parse](https://github.com/FabianFG/CUE4Parse) (739 stars) | [Apache-2.0](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/LICENSE) (yes); 27 parts in [NOTICE](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/NOTICE), labelled permissive or MS-PL. NOTICE **does not list OodleSharp**, which the package requires, and one entry (crunch) points at Epic's UnrealEngine repository | [NuGet](https://www.nuget.org/packages/CUE4Parse) 1.2.2.202612, 2026-12-02; monthly | C#, `net10.0`. The bundled native DLL is Windows x64 only | **DataTable, CurveTable, composite tables** ([folder](https://github.com/FabianFG/CUE4Parse/tree/master/CUE4Parse/UE4/Assets/Exports/Engine)), any object as JSON. [`UDataTable.WriteJson`](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/CUE4Parse/UE4/Assets/Exports/Engine/UDataTable.cs) writes a `Rows` map | **DEPEND only as our own trimmed source build** (section 5, items 1, 2 and 9), after a spike |
| [UAssetAPI](https://github.com/atenfyr/UAssetAPI) (528) | [MIT](https://raw.githubusercontent.com/atenfyr/UAssetAPI/master/LICENSE) (yes) | [1.1.0](https://www.nuget.org/packages/UAssetAPI), 2026-05-01 | C#, `net8.0` | Loose `.uasset` / `.umap`, "~4.13 to 5.7" (README on master; the README inside the 1.1.0 package still says 5.3, though its version list reaches 5.8). [DataTable rows](https://raw.githubusercontent.com/atenfyr/UAssetAPI/master/UAssetAPI/ExportTypes/DataTableExport.cs), raw Blueprint bytecode, JSON | **DEPEND only as our own trimmed source build**: the package embeds a repak binary with a key input, and `AC7Decrypt` (section 5, item 9) |
| [UAssetGUI](https://github.com/atenfyr/UAssetGUI) (1.1k) | [MIT](https://raw.githubusercontent.com/atenfyr/UAssetGUI/master/LICENSE) (yes) | v1.1.0, 2026-05-01 | C#, Windows (Wine on Linux) | `UAssetGUI tojson A.uasset B.json VER_UE5_1 [mappings]` | PROCESS, only if we do not use UAssetAPI |
| [repak](https://github.com/trumank/repak) (626) | [MIT](https://raw.githubusercontent.com/trumank/repak/master/LICENSE-MIT) or [Apache-2.0](https://raw.githubusercontent.com/trumank/repak/master/LICENSE-APACHE) (both opened) | [v0.2.3](https://github.com/trumank/repak/releases), 2026-01-02 | Rust. Binaries: Windows x64, Linux x64. **No macOS binary** since the 0.1.x releases | `.pak` list, get, unpack. Versions 2 to 5, 7, 8A, 8B, 9 and 11; its [README](https://raw.githubusercontent.com/trumank/repak/master/README.md) marks 1, 6 and 10 as unconfirmed | **DEPEND** as a library, built by us (section 5) |
| [retoc](https://github.com/trumank/retoc) (281) | [MIT](https://raw.githubusercontent.com/trumank/retoc/master/LICENSE) (yes) | [v0.1.5](https://github.com/trumank/retoc/releases), 2026-01-02 | Rust. Windows, Linux x64 and ARM64, macOS both | `.utoc`/`.ucas` list; `to-legacy` turns UE5 containers into files UAssetAPI reads. Best from UE 5.3 up ([README](https://raw.githubusercontent.com/trumank/retoc/master/README.md)) | PROCESS, with care: Oodle always on |
| [kismet-analyzer](https://github.com/trumank/kismet-analyzer) (127) | [MIT](https://raw.githubusercontent.com/trumank/kismet-analyzer/master/LICENSE) (yes) | no release seen | C# | Control-flow graphs of Blueprints, class tree | INSPIRE; code tier only |
| [FModel](https://github.com/4sval/FModel) (3.5k) | [GPL-3.0](https://raw.githubusercontent.com/4sval/FModel/master/LICENSE) (yes) | [2026-10-31](https://github.com/4sval/FModel/releases) | C#, desktop GUI on CUE4Parse | Same data as CUE4Parse, by hand. No CLI documented | PROCESS by hand: **import its JSON exports** |
| [UnrealExporter](https://github.com/whotookzakum/UnrealExporter) (49) | Apache-2.0 (badge) | archived | C# | Batch JSON export over CUE4Parse | INSPIRE. Its README points to key collections. Do not copy that |
| [UE4SS](https://github.com/UE4SS-RE/RE-UE4SS) (3.4k) | [MIT](https://raw.githubusercontent.com/UE4SS-RE/RE-UE4SS/main/LICENSE) (yes) | v4.0.0, 2026-11-12 | C++, Windows only | Makes `.usmap` mappings. **Injects a DLL into the running game** | **AVOID** in the product |
| [jmap](https://github.com/trumank/jmap) (163) | [MIT](https://raw.githubusercontent.com/trumank/jmap/master/LICENSE) (yes) | no release seen | Rust | Mappings and class defaults, from a **live process** or a memory dump | **AVOID** in the product; own builds only |
| [Dumper-7](https://github.com/Encryqed/Dumper-7) (2.5k) | **none found** | none | C++, injected DLL | C++ SDK headers | **AVOID**: no licence and injection |
| [UEViewer](https://github.com/gildor2/UEViewer) (3.0k) | MIT (README names LICENSE.txt; not opened) | UNVERIFIED | C++; UE 1 to 4 | Meshes, textures. No data tables | AVOID: art only |
| UnrealPak (Epic) | Unreal Engine EULA (page returned 403, UNVERIFIED) | with the engine | Installed with Unreal | Lists and extracts `.pak` | PROCESS, only from the user's own Unreal install |

**What the user must tell us.**
1. The game folder.
2. The engine version, for example 5.3. Readers need it ([example](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/README.md): `new VersionContainer(EGame.GAME_UE4_27)`).
3. For many UE5 games, a **mappings file** (`.usmap`). Cooked UE5 assets can drop property names ("unversioned properties"); without the file values cannot be named ([UAssetAPI](https://github.com/atenfyr/UAssetAPI), [UnrealExporter](https://github.com/whotookzakum/UnrealExporter)).

We accept a mappings file the user already has. We never make one: the known makers inject into or read the memory of a running game. For the user's **own** project none of this is needed. The editor's Python API writes a DataTable to JSON or CSV: `unreal.DataTableFunctionLibrary.export_data_table_to_json_file` and `export_data_table_to_csv_file` ([Epic docs](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/DataTableFunctionLibrary), read through a search result, not opened). This is the official route and beats every tool above for own projects.

### 2.2 Unity

| Tool | Licence (file opened) | Latest | Language, platforms | Data it gives | Class |
|---|---|---|---|---|---|
| [AssetsTools.NET](https://github.com/nesrak1/AssetsTools.NET) (706) | [MIT](https://raw.githubusercontent.com/nesrak1/AssetsTools.NET/main/LICENSE) (yes) | [3.0.6](https://www.nuget.org/packages/AssetsTools.NET), 2026-12-08 | C#, netstandard2.0/2.1, all platforms | Serialized files and bundles, **MonoBehaviour and ScriptableObject fields** once given the script layout by the add-ons `.MonoCecil` (3.0.6, Mono) or [`.Cpp2IL`](https://www.nuget.org/packages/AssetsTools.NET.Cpp2IL) (3.0.6, IL2CPP). The package holds no class database (`.tpk`): for builds stripped of type trees one must be supplied separately; [AssetRipper/Tpk](https://github.com/AssetRipper/Tpk) (MIT per page) makes them, but the licence of the Unity type data inside is UNVERIFIED | **DEPEND**, same .NET sidecar |
| [UnityPy](https://github.com/K0lb3/UnityPy) (1.6k) | [MIT](https://raw.githubusercontent.com/K0lb3/UnityPy/master/LICENSE) (yes) | [1.25.4](https://pypi.org/project/UnityPy/), 2026-10-03 | Python; Windows, macOS, Linux x64. No Linux ARM wheel | Same, `parse_as_dict()` gives plain data | Second choice. **Dependency traps** (section 5) |
| [Cpp2IL / LibCpp2IL](https://github.com/SamboyCoding/Cpp2IL) (3.2k) | [MIT](https://raw.githubusercontent.com/SamboyCoding/Cpp2IL/development/LICENSE) (yes) | 2022.1.0-pre-release.21, 2026-02-22. Still "work in progress" | C#, Windows, Linux, macOS x64 | Class and field layouts from IL2CPP; metadata up to 106, which the [notes](https://github.com/SamboyCoding/Cpp2IL/releases) call "latest 6000.5.0 alpha build". **IL2CPP games from newer Unity versions are not covered by this release** | DEPEND through AssetsTools.NET, for **layouts only** |
| [AssetRipper](https://github.com/AssetRipper/AssetRipper) (9.2k) | [GPL-3.0](https://raw.githubusercontent.com/AssetRipper/AssetRipper/master/LICENSE.md) (yes) | [2.1.0](https://github.com/AssetRipper/AssetRipper/releases), 2026-12-27. Unity 3.5 to 6000.6 | C#, local web app | Rebuilds a whole Unity project: **scenes, prefabs, ScriptableObjects**, scripts and all art | PROCESS, user-installed, off by default |
| [AssetStudioMod](https://github.com/aelurum/AssetStudio) (2.3k) | [MIT](https://raw.githubusercontent.com/aelurum/AssetStudio/AssetStudioMod/LICENSE) (yes) | v0.20.0, 2026-11-01 | C#; CLI on Windows, Linux, macOS | MonoBehaviour to JSON by CLI. **Detects UnityCN encryption and does not open it** | PROCESS, user-installed only. Do not bundle: its [README](https://raw.githubusercontent.com/aelurum/AssetStudio/AssetStudioMod/README.md) credits `zao/ooz` for Oodle, a fork of GPL-3.0 code (section 5, item 2) |
| [ILSpy, `ilspycmd`](https://github.com/icsharpcode/ILSpy) (27.4k) | [MIT](https://raw.githubusercontent.com/icsharpcode/ILSpy/master/LICENSE) (yes) | 11.3, 2026-12-12 | .NET tool, all platforms | C# source from Mono games | PROCESS, **code tier only** (section 6) |
| [Il2CppDumper](https://github.com/Perfare/Il2CppDumper) (9.8k) | [MIT](https://raw.githubusercontent.com/Perfare/Il2CppDumper/master/LICENSE) (yes) | v6.7.46, feed date 2025-03-01. Unity 5.3 to 2022.2 | C# | Dummy DLLs, script names | **AVOID**: behind on Unity 6; README offers to "bypass protection" |
| [Il2CppInspector](https://github.com/djkaty/Il2CppInspector) (3.1k) | AGPL-3.0 (README) | halted | C# | As above, plus game-specific decryption | **AVOID** |
| [Il2CppInspectorRedux](https://github.com/LukeFZ/Il2CppInspectorRedux) (784) | AGPL-3.0 (README) | 2025.1 named; Unity 5.3 to 6000.7a3 | C# .NET 9 | JSON metadata, widest version cover | AVOID: AGPL. It is ahead of Cpp2IL on new Unity versions (metadata 110), so this is a real gap, not a free choice |
| [Unity's UnityDataTools](https://github.com/Unity-Technologies/UnityDataTools) (848) | [Unity Companion License](https://github.com/Unity-Technologies/UnityDataTools/blob/main/LICENSE.md) (yes) | UNVERIFIED | C# .NET 9 | Build contents to SQLite, text dump | **AVOID** for other people's games (section 5) |
| [AssetBundleMCP](https://www.nuget.org/packages/AssetBundleMCP) | MIT (NuGet) | 0.2.5, 2025-12-18 | .NET 9 MCP server | Lists assets in a bundle, SQL over them | **AVOID.** Package opened: it contains Unity's `UnityFileSystemApi.dll` and `UnityDataTools.Analyzer`, so the Unity Companion License limit applies despite the MIT label |

**What the user must tell us.** Usually only the folder. The Unity version is in the files; stripped builds may hide it. Script layouts come from `Managed/*.dll` or from `GameAssembly` plus `global-metadata.dat` in the same folder.

**AssetRipper as a process.** It listens on `127.0.0.1` only, refuses foreign origins, has a headless option, "a browser window will not be launched automatically" ([source](https://github.com/AssetRipper/AssetRipper/blob/2.1.0/Source/AssetRipper.GUI.Web/Arguments.cs)) and plain POST routes: `/LoadFolder`, `/Export/UnityProject`, `/Export/PrimaryContent`, `/Reset`, with an OpenAPI document ([source](https://raw.githubusercontent.com/AssetRipper/AssetRipper/master/Source/AssetRipper.GUI.Web/WebApplicationLauncher.cs)). Version 2.1.0 also has an `/mcp` endpoint, but it holds **only two tools**, the version and whether it is the paid edition ([source](https://raw.githubusercontent.com/AssetRipper/AssetRipper/2.1.0/Source/AssetRipper.GUI.Web/MCP/BuildTools.cs)). Do not plan on that MCP server. An export writes the whole game's art to disk, which is what we do not want.

### 2.3 Godot, GameMaker, Ren'Py, RPG Maker, Bethesda, others

| Tool | Licence (file opened) | Latest | Language, platforms | Data it gives | Class |
|---|---|---|---|---|---|
| [gdsdecomp](https://github.com/GDRETools/gdsdecomp) (4.6k), Godot 2 to 4 | [MIT](https://raw.githubusercontent.com/GDRETools/gdsdecomp/master/LICENSE) (yes) | v2.7.4, 2026-10-11 | Godot app, Rust and .NET parts; headless CLI | `--list-files`, `--extract`, `--bin-to-txt`: **scenes and resources as text** (node trees, item `.tres`). Also GDScript source | **PROCESS**. Data options in the data tier; `--decompile` and `--recover` in the code tier. `--extract` writes **everything**, scripts and art too, so always pass `--include` for `.tscn`, `.scn`, `.tres`, `.res`, `.json`, `.csv` |
| [UndertaleModTool](https://github.com/UnderminersTeam/UndertaleModTool) (2.2k), GameMaker | [GPL-3.0](https://raw.githubusercontent.com/UnderminersTeam/UndertaleModTool/master/LICENSE.txt) (yes) | 0.9.2.0, 2026-08-23 | C#; GUI Windows; CLI Windows, Ubuntu, macOS | CLI `info`, `dump -s` (all strings), `dump -c` (code) ([source](https://raw.githubusercontent.com/UnderminersTeam/UndertaleModTool/master/UndertaleModCli/Program.cs)). Stats often sit in code. No code for YYC builds. `load -s` and `load -l` **run any C# script**, so only `info` and `dump` may be allowed | PROCESS, user-installed |
| [Underanalyzer](https://github.com/UnderminersTeam/Underanalyzer) (56) | MPL-2.0 (badge) | none seen | C# | GameMaker code library | INSPIRE |
| [unrpyc](https://github.com/CensoredUsername/unrpyc) (1.3k), Ren'Py | [MIT](https://raw.githubusercontent.com/CensoredUsername/unrpyc/master/LICENSE) (yes) | v2.0.4, 2026-02-24 | Python 3.9+ | `.rpyc` to `.rpy`: **the whole branching script** | PROCESS, code tier. Never `--try-harder` (made against obfuscation), never the in-game `un.rpyc` |
| [unrpa](https://github.com/Lattyware/unrpa) (779), Ren'Py archives | GPL-3.0 (badge; PyPI says v3 or later) | [2.3.0](https://pypi.org/project/unrpa/), 2019-12-25 | Python | Unpacks `.rpa` | **AVOID**: [calls `pickle.loads`](https://raw.githubusercontent.com/Lattyware/unrpa/master/unrpa/__init__.py) on the file, so a hostile archive can run code |
| [rpatool](https://github.com/Shizmob/rpatool) (629) | WTFPL (README) | archived 2025-09-02 | Python | Unpacks `.rpa` | AVOID: archived |
| [RPGMakerDecrypter](https://github.com/uuksu/RPGMakerDecrypter) (346) | [MIT](https://raw.githubusercontent.com/uuksu/RPGMakerDecrypter/master/LICENSE.txt) (yes) | v3.0.4, 2024-12-30 | C# | **Decrypts** XP, VX, VX Ace archives and MV/MZ files | **AVOID**: circumvention |
| [rvpacker-txt-rs](https://github.com/savannstm/rvpacker-txt-rs) (19) | WTFPL (README) | UNVERIFIED | Rust CLI | Text of unpacked RPG Maker 2000 to MZ and Wolf RPG data | INSPIRE. MV/MZ need only a JSON reader |
| [Spriggit](https://github.com/Mutagen-Modding/Spriggit) (139) | [GPL-3.0](https://raw.githubusercontent.com/Mutagen-Modding/Spriggit/main/LICENSE) (yes) | 0.41.0, 2026-07-08 | C#, CLI | Bethesda `.esp/.esm` to **YAML or JSON**: items, quests, dialogue, cells | PROCESS, user-installed. Best Bethesda choice. It [downloads its translation packages from NuGet when it runs](https://github.com/Mutagen-Modding/Spriggit), so it cannot run in a no-network sandbox on first use. Safest: the user runs it and we import the output |
| [Mutagen](https://github.com/Mutagen-Modding/Mutagen) (185) | GPL-3.0 (badge) | [0.55.0](https://www.nuget.org/packages/Mutagen.Bethesda), 2026-12-14 | C# library | Same, as a library | AVOID: linking it would make our sidecar GPL |
| [xEdit](https://github.com/TES5Edit/TES5Edit) (921) | MPL-2.0 (badge) | 4.1.5s, 2026-11-20 | Delphi, Windows | Oblivion to Starfield, record editor | PROCESS, by hand |
| [tes3conv](https://github.com/Greatness7/tes3conv) (31) | [MIT](https://raw.githubusercontent.com/Greatness7/tes3conv/master/LICENSE) (yes) | v0.4.1, 2025-06-07 | Rust | Morrowind plugin to JSON | PROCESS. Small, clean, a good test case |
| [ValveResourceFormat](https://github.com/ValveResourceFormat/ValveResourceFormat) (2.7k), Source 2 | [MIT](https://raw.githubusercontent.com/ValveResourceFormat/ValveResourceFormat/master/LICENSE) (yes) | 21.2, 2026-11-26 | C#, CLI and library, **`net11.0` only** | VPK archives, maps, resources | DEPEND later. Not in the same sidecar unless that moves to .NET 11 (CUE4Parse is `net10.0`) |
| [jomini](https://github.com/nickbabcock/jomini) npm 0.11.0 | MIT (npm field) | 2026-11-20 | JS/WASM | Paradox plain-text script: events, techs, units | DEPEND, runs in our Node process |
| [inkjs](https://www.npmjs.com/package/inkjs) 2.4.1; [ink](https://raw.githubusercontent.com/inkle/ink/master/LICENSE.txt) | MIT (ink file opened) | 2026-12-22 | JS | Runs compiled ink stories and, through `inkjs/full`, also **compiles `.ink` source** (README in the package) | DEPEND, dialogue import |
| [Factorio `--dump-data`](https://wiki.factorio.com/Command_line_parameters) | the game's own switch | current | the game | All recipes, items and tech as JSON, **from the maker** | The model case. Import its file |
| [QuickBMS](https://aluigi.altervista.org/quickbms.htm) | UNVERIFIED (site returned 503) | 0.12.0 per winget listings | C | Raw unpacking of unknown archives by script | AVOID: script packs mix in decryption |
| Noesis | proprietary freeware (not checked) | UNVERIFIED | Windows | Models and textures | AVOID: art only |

**RPG Maker MV/MZ.** `data/*.json` normally ships as plain JSON. The maker's published MV core script confirms it: `loadDataFile` passes the text straight to `JSON.parse`, with no decryption ([source](https://raw.githubusercontent.com/rpgtkoolmv/corescript/master/js/rpg_managers/DataManager.js); MZ's script was not read). The engine's own option encrypts images and audio and keeps the key in `System.json` ([library docs](https://docs.rs/crate/rpgm-asset-decrypter-lib/3.0.1/source/README.md)). So items, enemies, skills, maps and events can be read with no tool. Do not read the key. Some makers encrypt the data folder with [add-ons](https://gbrogames.itch.io/rpgm-data-folder-encrypter): then refuse.

**Ren'Py archives.** Ren'Py's own docs say archiving, "while not very secure", "protects files from casual copying" ([docs](https://www.renpy.org/doc/html/build.html)). The version 3 index is XORed with a key printed in the file's first line ([unrpa source](https://raw.githubusercontent.com/Lattyware/unrpa/master/unrpa/versions/official_rpa.py)). Whether that is a protection measure is open **[COUNSEL]**. Default: refuse, and offer loose `.rpy` files only.

## 3. Which tools give design data, not art

| What the designer wants | Unreal | Unity | Godot | GameMaker | Ren'Py | RPG Maker MV/MZ | Bethesda |
|---|---|---|---|---|---|---|---|
| Item and enemy stats | DataTable (CUE4Parse, UAssetAPI) | ScriptableObject (AssetsTools.NET) | `.tres` (gdsdecomp) | mostly in code | script variables | `Items`, `Enemies`, `Weapons` JSON | Spriggit |
| Growth curves | CurveTable, curve assets | AnimationCurve fields | `Curve` resources | code | rare | class parameter arrays | records, scripts |
| Level graph (rooms, exits, placed things) | `.umap` actors | scene objects (AssetRipper, AssetsTools.NET) | scene text | rooms (GUI or own script) | labels and jumps | `MapNNN.json` transfers | cells and doors |
| Dialogue tree | StringTable, dialogue assets; plugin formats vary | TextAsset, ink or Yarn files, or a plugin's own objects | JSON, `.tres` | strings, code | `.rpy` script | event commands | dialogue records |
| Quest logic | tables or Blueprints | objects or C# code | scripts | code | script flags | switches, variables | quest records |

Rule of thumb: **numbers are data, rules are code.** A table gives "sword damage 12". How damage is used is in code, which is the legally harder tier. So the app must label what it knows (value found) and what it infers (rule), and never call a missing thing absent.

There is no general reader for dialogue plugins. The format changes per game. Plan for "show the user the object shapes found, let them map the fields", not a list of supported plugins.

## 4. What is refused, and what is allowed

| Situation | How it shows | Answer |
|---|---|---|
| AES-encrypted Unreal pak or IoStore | Encrypted flag in the pak footer, in the container header, **or on a single file inside an unencrypted pak**, so check both levels; repak wants a [256-bit `--aes-key`](https://github.com/trumank/repak) | **Refuse.** No key field. Finding or accepting a third-party key is circumvention |
| Game-specific Unreal scrambling | CUE4Parse carries [`GameTypes/*/Encryption`](https://github.com/FabianFG/CUE4Parse/tree/master/CUE4Parse/GameTypes) code for more than 25 games. `RocketLeagueAes` **downloads a key list** from a personal GitHub repository when first used (`LoadKeys`, seen in the 1.2.2.202612 DLL) | **Refuse.** Never select a game-specific version value; use generic engine versions only. Better: leave these files out of our build |
| UnityCN or other encrypted bundle, encrypted `global-metadata.dat` | Bundle flag; unknown metadata magic | **Refuse.** UnityPy holds [a key brute-forcer](https://pypi.org/project/UnityPy/) (`ArchiveStorageManager.brute_force_key`, read in the 1.25.4 source). Must be unreachable |
| Encrypted Godot pack | Directory or file flag. The key sits in the game binary ([docs](https://docs.godotengine.org/en/stable/engine_details/development/compiling/compiling_with_script_encryption_key.html)) | **Refuse.** Never pass `--key` |
| RPG Maker `.rgssad`, `.rgss2a`, `.rgss3a`, `.rpgmvp`, `.png_` | File extension, header | **Refuse** the archive; plain `data/*.json` is fine |
| DRM (packed executable), anti-cheat folder present | Known folders and section names | **Refuse** the executable. Never launch or attach. Ask before reading data files |
| Making a `.usmap` or dumping metadata from a running game | UE4SS, Dumper-7, jmap, GameGuardian | **Refuse.** Injection or process memory; can also cost the user an online account |
| Obfuscated names or code | Unreadable identifiers, `--try-harder` | **Refuse** to undo; report as unknown |
| User's **own** game, encrypted | User says so | Tell them to use the project or an unencrypted build. Still no key field in version one |
| Unencrypted container, third-party game | No flag set | Data tier, after a rights statement |
| Plain files, official mod kits and dumps | Text, JSON, XML | Allowed, after the same rights statement |
| Consoles, mobile store packages, server data | Package type | Out of scope |

A technical refusal is stronger than a written one. **repak's library makes encryption a build feature**: `default = ["compression", "encryption"]` ([Cargo.toml](https://raw.githubusercontent.com/trumank/repak/master/repak/Cargo.toml)). Built with `default-features = false, features = ["compression"]` it has no AES code: an encrypted index ([pak.rs](https://raw.githubusercontent.com/trumank/repak/master/repak/src/pak.rs)) and an encrypted single file ([entry.rs](https://raw.githubusercontent.com/trumank/repak/master/repak/src/entry.rs)) both return `Error::Encryption`, and an Oodle file returns `Error::Oodle`. That is a clean gate for `.pak`.

**But this only holds if nothing else in the product can decrypt.** The UAssetAPI 1.1.0 package embeds a second repak binary (`repak_bind`, Windows and Linux) with a key input (`pak_builder_key`) and an Ace Combat 7 decryptor (`AC7Decrypt`). retoc and CUE4Parse always carry AES. So either cut that code from our own builds, or check the encrypted flag first, offer no key input, and do not claim "cannot decrypt".

## 5. Traps found in the "permissive" tools

1. **Oodle.** Many UE4/5 games compress with Oodle, which is Epic's. repak's CLI has it on by default (`default = ["oodle"]`, [file](https://raw.githubusercontent.com/trumank/repak/master/repak_cli/Cargo.toml)) and **downloads the library at run time** from a third-party GitHub repository ([source](https://raw.githubusercontent.com/trumank/repak/master/oodle_loader/src/lib.rs)). retoc always links that loader ([file](https://raw.githubusercontent.com/trumank/retoc/master/retoc/Cargo.toml)). CUE4Parse has [the same kind of downloader](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/CUE4Parse/Compression/OodleHelper.cs), but only if our code calls `OodleHelper`. By default it uses the managed OodleSharp package and downloads nothing ([Compression.cs](https://raw.githubusercontent.com/FabianFG/CUE4Parse/master/CUE4Parse/Compression/Compression.cs)). `ZlibHelper` and `UnluacHelper` are two more optional downloaders. That repository has no licence and says its files fall under the Unreal Engine EULA ([README](https://github.com/WorkingRobot/OodleUE)). So: no download, no bundling. If the user has Unreal installed, point at their copy **[COUNSEL]**. Otherwise say "compressed with Oodle, not readable". Expect this for many UE5 games. A silent download also cuts against the reference roadmap's local-first promise. (Its exact words are "No outbound cloud tunnels", not "no outbound" traffic at all.)
2. **Open Oodle decoders are GPL at the root.** The original, [ooz](https://github.com/powzix/ooz), has no LICENSE file on its page, but its source header says **GNU GPL version 3 or later** ([kraken.cpp](https://raw.githubusercontent.com/powzix/ooz/master/kraken.cpp)). [oozextract](https://github.com/lvlvllvlvllvlvl/oozextract) (0.5.8) says MIT on crates.io but its README says it was ported from a fork of ooz, so the MIT label is doubtful. `oozle` is labelled GPL-3.0-or-later. AssetStudioMod credits the same family. [OodleSharp 0.0.1](https://www.nuget.org/packages/OodleSharp/0.0.1) (2026-06-04, labelled MIT, "a C# port of the Oodle compression library") states no source at all: it may come from ooz (GPL) or from Epic's binary (EULA). **CUE4Parse requires it**, so shipping the CUE4Parse package ships it. AVOID all of them until the author answers in writing or counsel clears it **[COUNSEL]**.
3. **FMOD inside UnityPy.** UnityPy requires `fmod_toolkit`, which [ships FMOD Engine 2.00.10 binaries](https://pypi.org/project/fmod-toolkit/) under an MIT label. FMOD is commercial software. Bundling UnityPy means redistributing it.
4. **GPL code in an MIT wheel.** UnityPy's optional `TypeTreeGeneratorAPI` 0.0.10 is labelled MIT. Its Linux x64, Windows x64 and macOS ARM libraries all contain `AssetRipper.SerializationLogic.dll` (all three wheels read), a project of the [GPL-3.0 AssetRipper repository](https://github.com/AssetRipper/AssetRipper/tree/master/Source). Its README also credits UnityCsReference, which is under the [Unity Reference Only License](https://github.com/Unity-Technologies/UnityCsReference/blob/master/LICENSE.md). IL2CPP games need this package in UnityPy. This is why AssetsTools.NET is the first choice. (Its IL2CPP add-on also pulls in `AssetRipper.Primitives`, but that is a separate project and its package is labelled MIT.)
5. **Unity's own tool forbids our use.** The Unity Companion License says the work may not "be used for competitive analysis or to develop a competing product or service", and only with content made under a valid Unity licence ([text](https://unity.com/legal/licenses/unity-companion-license)). Fine for a user's own Unity build. Not for studying a rival's game.
6. **Name squatting.** `repak` 0.1.0 on [crates.io](https://crates.io/crates/repak) is published from `berkus/repak`, not `trumank/repak`. Pin the git commit.
7. **Hostile files.** These parsers read untrusted binaries. unrpa runs pickle. unrpyc has its own [safe unpickler](https://raw.githubusercontent.com/CensoredUsername/unrpyc/master/decompiler/magic.py). Every reader must run as a separate process, no network, read-only on the game, one output folder, with memory and time caps. Our bubblewrap sandbox is Linux only; Windows and macOS need their own answer.
8. **Upkeep.** Formats change with every engine release. CUE4Parse ships monthly; FModel's last three releases are December 2025, August 2026 and October 2026. Cpp2IL's last is February 2026 and is already behind Unity. Expect a version bump each quarter.
9. **Hidden extras inside the two main Unreal packages.** CUE4Parse 1.2.2.202612: the key-list download, about 30 game decryptors, three downloaders, and a native DLL that is Windows x64 only. UAssetAPI 1.1.0: the embedded repak binary with a key input, written out and loaded by `PakBuilder`, and `AC7Decrypt`. Both licences allow a trimmed source build. For UAssetAPI leave out the [`Pak` folder](https://github.com/atenfyr/UAssetAPI/tree/master/UAssetAPI/Pak), the two `repak_bind.*.gz` files and `AC7Decrypt.cs`; its master branch is already version 2.0.0 on .NET 10, so pin a commit. For CUE4Parse leave out `GameTypes/*/Encryption`, the downloaders and OodleSharp, and state the changes as Apache-2.0 requires. How deep these cuts go was not tested.

## 6. The law, briefly **[COUNSEL]**

- **Ideas and functions are free.** Neither a program's functionality nor its data file format is protected by copyright in computer programs ([SAS v WPL, C-406/10](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406), para 39). The court left open that a data format could still be protected as a work of its own (para 45). A lawful user may "observe, study or test" a program to find its ideas, and a contract cannot take that away ([Directive 2009/24, Art. 5(3), Art. 8](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32009L0024)).
- **That right covers loading, displaying, running, transmitting and storing. It does not name decompiling.** Decompiling without permission is allowed only where indispensable for interoperability, and the result may not be used "for goals other than" that (Art. 6(1), 6(2)). Learning a combat formula is not interoperability. The other route, fixing errors ([Top System, C-13/20](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62020CJ0013)), does not fit either. **One route the first draft missed:** the text and data mining exception (below) expressly covers Article 4(1)(a) and (b) of the software directive, which means copying and translating program code. Whether it lets anyone decompile a lawfully bought game for automated analysis is a serious question for counsel. Until answered, keep code behind "my own game or permission".
- **Games are more than programs.** Art and sound are protected with the work by the general copyright directive, and encryption counts as a protection measure ([Nintendo v PC Box, C-355/12](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62012CJ0355), paras 23 and 27). So the ban on circumvention applies ([2001/29, Art. 6](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32001L0029)). It also covers **supplying tools and services** for it (Art. 6(2)), so it reaches the licensor, not only the user. The US rule is alike ([17 USC 1201](https://www.law.cornell.edu/uscode/text/17/1201)).
- **Data tables are not clearly free.** Single facts ("damage 12") are not the problem. Bulk copying might be: text, names and descriptions are protected, and a database right exists where the maker shows substantial investment in obtaining, verifying or presenting the contents, against taking all or a substantial part ([96/9, Art. 7](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:31996L0009)). A text and data mining exception covers "lawfully accessible works", with copies kept only as long as needed, unless rights are reserved ([2019/790, Art. 4](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0790)). Whether a game's EULA is such a reservation is for counsel.
- **Bulgaria (text with changes up to State Gazette 70/2024, [PDF in Bulgarian](https://kttc.tu-sofia.bg/wp-content/uploads/2025/03/1_9_%D0%97%D0%90%D0%9A%D0%9E%D0%9D-%D0%97%D0%90-%D0%90%D0%92%D0%A2%D0%9E%D0%A0%D0%A1%D0%9A%D0%9E%D0%A2%D0%9E-%D0%9F%D0%A0%D0%90%D0%92%D0%9E-%D0%A1-%D0%98%D0%97%D0%9C%D0%95%D0%9D%D0%95%D0%9D%D0%98%D0%AF%D0%A2%D0%90-%D0%9E%D0%A2-2024.pdf)).** Art. 71(2): observing and testing is allowed. Art. 71(3): translating code only for interoperability. Art. 26e: text and data mining with lawful access, naming computer programs and databases, unless the rightholder forbids it; for works offered online the ban counts only if software can read it. Art. 97(6): fines for knowingly getting around protection measures. **Art. 97(7): the same fines for making, distributing or advertising devices or services mainly meant for that, so it reaches the maker of this product.** Art. 93v: database right. Counsel must confirm nothing changed since.
- **REA agrees.** Its own `DISCLAIMER.md` refuses circumvention of DRM and anti-cheat, and copying of protected code and assets. Our rules should be at least as strict.

## 7. What this means for the roadmap

**A. Three evidence tiers, shown to the user in these words.**

| Tier | Input | Who may use it |
|---|---|---|
| 1. Plain | Loose JSON, XML, CSV, scripts, official dumps, FModel or Spriggit exports the user made, play notes | Everyone, with a rights statement |
| 2. Data | Tables, scenes and objects inside **unencrypted** containers | A rights statement for each game. Third-party use only after counsel agrees |
| 3. Code | Decompiled C#, GDScript, GML, Blueprints, `.rpyc` | "My own game" or "I have written permission" only |

**B. Build order.**
1. Tier 1 readers in our own TypeScript: generic JSON/CSV/XML, RPG Maker MV/MZ, Factorio dump, Paradox text (jomini), ink. Biggest value, no new process, no hazard.
2. The gate: engine identification from REA (Unity, Godot, Unreal, GameMaker), our own detectors for the rest (RPG Maker, Ren'Py, Bethesda, Paradox, Factorio), then an **encryption and protection check** that answers READABLE, ENCRYPTED, UNKNOWN. Unknown is treated as encrypted.
3. A `.NET` sidecar we write, with AssetsTools.NET 3.0.6 for Unity, and a **trimmed source build** of UAssetAPI for Unreal (section 5, item 9). Paks through our own small Rust build of repak with encryption and Oodle compiled out. Target .NET 10.
4. CUE4Parse for UE5 IoStore, as a trimmed source build without OodleSharp, game decryptors and downloaders. Decide after a spike on a game we built ourselves. **Blocked until OodleSharp is out or its origin is cleared.** Without it, Oodle-compressed games stay unreadable, which may be most UE5 games; that may make this step not worth building.
5. gdsdecomp as a downloaded helper: `--list-files`, `--extract` with an `--include` list, `--bin-to-txt`.
6. Optional connectors for tools the user installed: AssetRipper, Spriggit, UndertaleModCli, ilspycmd. Tier 3 last.

**C. One neutral output format.** Every reader writes the same shapes: `Table` (name, columns, rows), `Curve`, `Graph` (nodes, edges, kind), `StringRef`. Each row carries source file, tool, tool version and offset or object id. Coverage is stated: read, cut, refused, unreadable, with reasons. An empty result reads "not assessed", as in house rule 6.

**D. Never store or send the expression.** Keep numbers, column names, counts and graph shape. Drop art and audio before they touch disk. Cap text at a short sample. Do not send a third party's dialogue to the model. The concept the author sees is our own wording, accepted by the author (rule 1), and not copied text (rule 7). Delete raw extracts after the run by default.

**E. Allowlist arguments, not tools.** Each connector has a fixed list of permitted verbs and flags. Test that no path can produce `--aes-key`, `-a`, `--key`, `--try-harder`, `set_assetbundle_decrypt_key` or `brute_force_key`. Test that no reader opens a socket. Also block UndertaleModCli's `load` (it runs scripts), gdsdecomp's `--load-custom-bytecode` and every writing verb. Seed encrypted fixtures for each engine, including one encrypted file inside a plain pak, and require a refusal by name. Scan the shipped sidecar for `AC7Decrypt`, `repak_bind`, `RocketLeagueAes`, `OodleSharp` and any URL.

**F. Fixtures are ours.** Build tiny games in Unreal, Unity (Mono and IL2CPP), Godot and GameMaker, encrypted and not. No commercial game file enters the repository or CI.

**G. Licences.** Most things here are DEPEND or PROCESS. The two trimmed Unreal libraries are modified copies, so treat them as **PORT**: record commit and changes in `docs/carve-manifest.md` and `NOTICE`. Ship notices for Apache-2.0 (CUE4Parse NOTICE) and MIT parts. Do not bundle GPL tools in version one; detect them, link to their download page, check a pinned version and hash.

**H. Against the reference roadmap.** It has no reverse engineering phase and no legal gate, so this is a new phase. Its local-first promise needs the download blocks above. The feature should be named "study a game" or similar in the product, not "rip" or "extract".

## 8. Questions for the owner

1. May tier 2 be used on other people's commercial games at all, or only after counsel's written view?
2. Is "encrypted means refused, with no key field, even for your own game" accepted for version one?
3. May tier 3 (code) ship at all, limited to own or permitted games?
4. Are Ren'Py `.rpa` archives treated as protected (refused)?
5. Is a .NET runtime in the installer acceptable? It adds size but covers Unreal and Unity (Source 2 needs .NET 11).
6. Which engines matter first? This report suggests RPG Maker and plain files, then Unity, Unreal, Godot.

## 9. Could not verify

- Epic's EULA text (page returned 403): the rules for UnrealPak and for a user's Oodle copy.
- QuickBMS and Noesis licences.
- LICENSE files not opened: Il2CppInspector (both), UEViewer, unrpa, rpatool, rvpacker-txt-rs, Mutagen, Underanalyzer, xEdit, UnrealExporter, AssetBundleMCP, inkjs (404 at the two paths tried), TypeTreeGeneratorAPI's repository. (jomini's was read in the npm package: MIT text.) Licence is from the page badge, README or package field.
- Where OodleSharp's code came from.
- The licence of the Unity type data in `.tpk` class databases, and which builds need one.
- How much CUE4Parse and UAssetAPI break when trimmed as section 5, item 9 says.
- That Dumper-7 has no licence file at all: none was seen in a cut-off root listing.
- Year of the Il2CppDumper release: the page and the feed disagree.
- Which AssetRipper release first had `/mcp`.
- Whether the free AssetRipper export of ScriptableObjects is complete, and what the paid edition adds.
- How well CUE4Parse reads Oodle data with OodleSharp alone (the code registers it as the default; not run).
- That RPG Maker **MZ** data JSON is never encrypted by the engine itself (MV's core script was read and does not).
- Whether the Bulgarian Act changed after State Gazette 70/2024.
- No tool was run. Extraction quality on real games is untested.

## Verification

Second pass on 2026-12-28 by a separate reviewer told to try to break the report. Nothing was run. The NuGet, PyPI and npm packages were downloaded and read as files.

**Re-checked and confirmed**
- Licence files opened again: CUE4Parse, UAssetAPI, repak (both), retoc, jmap, AssetsTools.NET, Cpp2IL, AssetStudioMod, ILSpy, gdsdecomp, ValveResourceFormat, AssetRipper, Spriggit, ink, RPGMakerDecrypter. FModel opened for the first time.
- Versions and dates from the registries: CUE4Parse, UAssetAPI, AssetsTools.NET, Cpp2IL, ilspycmd, ValveResourceFormat, UnityPy, Spriggit, Mutagen, jomini, inkjs, rea-agents, OodleSharp.
- repak's feature flags, including that the library refuses both encrypted indexes and encrypted single files when built without `encryption`. This recommendation stands and is now better supported.
- The run-time Oodle download in repak and retoc, FMOD 2.00.10 in `fmod_toolkit`, `brute_force_key` in UnityPy, `pickle.loads` in unrpa, AssetRipper's two-tool MCP server and local-only address.
- Quotes from the Unity Companion License, Ren'Py docs, REA's disclaimer and notes, Directive 2009/24 Arts. 5(3), 6 and 8, Directive 2019/790 Art. 4, and C-355/12 paras 23 and 27.

**Changed**
1. ooz is **GPL-3.0-or-later** (source header), not "no licence". This taints its ports and touches AssetStudioMod.
2. CUE4Parse: DEPEND became a trimmed source build. Its required package OodleSharp has no stated origin and is missing from NOTICE, and it holds code that downloads a key list.
3. UAssetAPI: "no key handling" was wrong for the package as a whole. It embeds a repak binary with a key input and a game decryptor.
4. CUE4Parse does not download Oodle by itself; the managed package is the default.
5. AssetBundleMCP: INSPIRE became AVOID. Unity's code was found inside it.
6. `AssetsTools.NET.Cpp2IL` is 3.0.6, not 3.0.4. Cpp2IL stops at a Unity 6000.5 alpha.
7. ValveResourceFormat needs .NET 11, so not the same sidecar as planned.
8. The GPL part in TypeTreeGeneratorAPI is in the Windows and macOS wheels too.
9. REA names Unreal and GameMaker as well, by file layout only.
10. repak's pak versions are not a full "2 to 11".
11. Epic's official DataTable export functions were added; the page first cited does not describe export.
12. Law: a current Bulgarian text replaced the one from 2000; the supplier rule in Art. 97(7), the mining exception for program code, the SAS caveat and the database right were added.
13. Tool hazards added: UndertaleModCli runs scripts, Spriggit downloads packages at run time, gdsdecomp `--extract` writes art and scripts too.

**Not re-checked:** star counts beyond those pages opened, xEdit and Il2CppDumper dates, the Paradox and Bethesda output quality claims, C-13/20 and Directive 2001/29 beyond loading the texts, and the table in section 3, which is a judgement, not a sourced fact.
