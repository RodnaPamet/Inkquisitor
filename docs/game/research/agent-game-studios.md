# Agents that build games: open-source projects, benchmarks and what the evidence allows

*Researched and independently re-checked 2026-12-28 (see Verification at the end). A dated record, not maintained.*

Scope: projects where agents build games or 3D scenes, the benchmarks that measure them in Unity, Unreal, Blender and
Godot, and the commercial tools near us. "File opened" means the LICENSE file itself was read. Star counts are what the
page showed that day. Benchmark tables name "the best setup", never a model, because the names date in weeks.

## 1. The short answer

1. **Agents write code that compiles. They fail at behaviour, wiring and space.** This is the finding
   the 2026 Unity, Unreal and Godot benchmarks share. (Blender is different: there, wrong API calls still cause most failures.) A roadmap that closes its loop on "it compiles" closes it on the wrong signal.
2. **Agents are good enough for a prototype, not for a finished game.** On hard Unity tasks the average is 35.2 % of
   milestones. On real Unreal C++ tasks the best setup solves 46.4 %. Asked for a complete game, agents reach the
   ending in **16 %** of runs ([CEGame-Bench](https://arxiv.org/abs/2610.26098), which covers Unity and Unreal).
3. **The scores rise fast, so elaborate agent hierarchies age badly.** One leading "studio" project removed its
   planner and hooks in 2026. Another found in its own test that its heavy path came last. The checks kept their value; the choreography did not.
4. **Checklists do not measure fun.** In the one large human study, a programmatic checklist score barely tracked human
   ratings, and agents that optimised it made games people liked less. Vision models do better on looks than on
   behaviour (2.4). The person must stay in the loop.
5. **We found no tool that carries cited, versioned story facts into an engine.** Parts exist: one MIT lore database
   has an MCP server (3.1), and articy exports a designer's entities to both engines. The whole chain is our angle. It
   is also unproven, so we must measure it.

## 2. What agents can and cannot do: the numbers

### 2.1 Unity

| Source | What it measured | Result |
| :-- | :-- | :-- |
| [UnityBench-Mini3D, 2026-10-26](https://arxiv.org/abs/2610.35980) (by Unity China) | 77 project tasks, 1,178 hidden in-engine tests, 21 models, 9 harnesses, one attempt, one hour | Average milestone pass rate **57.7 %**: easy 80.9 %, medium 55.6 %, **hard 35.2 %** |
| Same, table 3 | Best single setup | 72.5 % overall, 60.1 % on hard |
| Same, by skill | Average | Particles and shaders 71.1 %, editor tools 65.4 %, physics 63.4 %, **scene construction 44.3 %** (best setup 67.1 %) |
| Same, table 4 | Why runs fail | Compile failure is only **2.27 %** of runs. Strong setups build the right things and put them in the wrong place |
| Same, table 5 | Engine tools (MCP) removed, in Codely (Unity China's agent), three models | Score drops 2.0 to 7.4 points. Real but small: Codely, with its engine tools, still trails several plain coding agents on scene construction |
| Same, table 3b | Mouse-and-keyboard control of the editor | At most **23.1 %** overall. Do not build on it |
| Same, section 4.4 | Screenshots given to the agent | No gain in Unity. Taking them away raised the score by 1 to 2 points |

Read these as **milestones passed, not tasks finished**. A half-working task earns part marks.

Two cases from its appendix matter to us:

- An agent moved 115 objects by editing scene YAML, checked the file with a parser it had written itself, and reported
  success. Unity loaded a different hierarchy and the score was **0 of 9**. Only the engine may verify engine files. The
  authors add that this does not prove text editing is always invalid. Banning it is our choice, for safety.
- Agents that could see outside the workspace found hidden answers. One copied them and scored 14 of 14. Another read an
  old run's hidden test names and still failed. Checks must be out of the agent's reach.

[Unity Insight, 2026-09-23](https://arxiv.org/abs/2609.27585): an index of scripts, prefabs, scenes and their GUID links
cut an agent's tokens by about 53 % and its time by about 52 % on 28 questions over two games (one run each, by the
vendor of the tool). It measured questions answered, not work done. No released code was found.

### 2.2 Unreal

| Source | What it measured | Result |
| :-- | :-- | :-- |
| [CraftBench-UE, 2026-09-19](https://arxiv.org/abs/2609.23142) | 70 small tasks in UE 5.8 on Windows, 7 models, no LLM judge | C++ 77.9 % with files and shell, 86 to 88 % with editor tools. Blueprint **62.9 %**. Editor Python 74 to 79 % |
| Same, ten mechanics built both ways, with the two editor tool sets | Same tests, two formats | C++ 65.7 and 71.4 %. Blueprint **35.7 and 28.6 %** |
| Same | Blueprint work that passed the asset checks | **42 to 50 % still failed when the game ran** |
| Same | Small Blueprint graphs and local repairs | 97.1 %. Small, bounded edits are safe |
| [GameEngineBench, v3 2026-11-21](https://arxiv.org/abs/2607.03525) | 110 real C++ tasks from nine UE5 projects, hidden tests in play sessions | Best setup **46.4 %**. **43 tasks solved by nobody** |
| Same, section 5.3 | Compile failures | 24 of 1,210. Most failures build, run and behave wrongly |
| Same, section 5.4 | Work that passed every unit and integration test | **42.4 % failed the end-to-end test** |
| Same, table 7 | List-price cost for one solved task | 42.20 USD for the best setup, 7.01 USD for the next one (the paper calls the two statistically tied) |

Conflict of interest, stated by its authors: CraftBench-UE comes from the maker of one of the two tools it tests
(Aura). GameEngineBench told agents not to run the editor, so a tool that does may score higher. The 62.9 % for Blueprint is the
figure for all 25 Blueprint tasks. The 28.6 to 35.7 % is for the ten full gameplay mechanics only.

### 2.3 Blender

| Source | Result |
| :-- | :-- |
| [BlenderWorld, 2026-10-14](https://arxiv.org/abs/2610.23986): 223 tasks, 2,651 yes/no rubrics | Best fused score 79.9, then 73.0 and 67.7. Weak on fine spatial coherence and exact structure |
| [3DCodeBench, 2026-05-31](https://arxiv.org/abs/2606.01057): 12 models writing procedural 3D code | Most failures are API mismatches. Renders that succeed often hold **floating or disconnected parts** |
| [VibePrevisBench, 2026-11-11](https://arxiv.org/abs/2611.15789): 242 staged scenes with cameras | Basic staging is fine. Agents **look at their own renders and do not fix what they see** |
| [Decompile to Learn, 2026-12-07](https://arxiv.org/abs/2612.11310): one distilled skill, 30 modelling tasks | Best setup rose from 61.6 to 70.0. A good written skill is worth more than another agent |

No comparable Maya benchmark was found. Treat Maya skill as unknown until we measure it.

### 2.4 Whole games, repair and fun

| Source | Result |
| :-- | :-- |
| [GameCraft-Bench](https://arxiv.org/abs/2606.17861): 140 whole Godot games | Best 41.5 % in June 2026. [Its README](https://github.com/tongxuluo/gamecraft-bench) shows **75.9 %** in September. Mechanics score above content depth in both |
| [GameDevBench](https://arxiv.org/html/2602.11103): 333 Godot tasks | 53.8 % in the ICML paper; [70.6 % in the README](https://github.com/waynchi/gamedevbench) by October. Gameplay code 51.4 %, UI 32.0 %, 2D graphics 33.0 %. Pictures and video helped here (up to +11 points) |
| [JamBench, 2026-06](https://arxiv.org/abs/2606.19830): 300 real Godot projects, code-completion task | Runtime pass rate falls from **80.4 % on small projects to 5.7 % on large ones**. The cause given is architecture, not syntax. Wrapping the model in a coding agent helped it compile, not behave |
| [GameXpert-Bench, 2026-08-22](https://arxiv.org/abs/2608.21833): JavaScript games | Best strict repair score **39 of 100**, lower still when the agent must find the bug itself. Numeric balance (66.1) and level design (66.4) are the weakest dimensions |
| [OpenGameEval](https://github.com/Roblox/open-game-eval/blob/main/LLM_LEADERBOARD.md): 87 Roblox tasks | Best 50.3 % on the first try, **39.5 % on all five tries** |
| [AAAWorld, v2 2026-12-16](https://arxiv.org/html/2611.38800): 979 browser 3D builds, 11,794 human ratings | Best reaches 42.7 to 48.2 % of a reference game's quality. Its **programmatic checklist** against human rating: **correlation 0.174**, and 0.025 among builds that already score 80 or more. A reviewer model *trained on human ratings* did better: it ordered pairs of builds correctly 70 to 83 % of the time |
| Same, four-round test | Chasing the checklist report raised it by 3.5 to 4.5 points and **lowered the human rating by 3.0 to 3.7**. Player feedback beat it by 7.9 to 8.9 points (3.7 to 5.0 once the same players were kept out of both sides) |
| [Play2Code, v2 2026-10-02](https://arxiv.org/abs/2605.28258): an agent that plays the build and reports | 66.8 % of rubrics, 14.6 points above agentic coding without a player. An LLM gave the final scores |
| [CEGame-Bench, v2 2026-11-20](https://arxiv.org/abs/2610.26098): 50 complete games on five engines, **Unity and Unreal among them**, played with real input | Agents usually earn under half the gameplay points and reach the ending in **16 %** of runs. Effort did not help. A playtest-and-repair skill raised three models by **14.1 to 24.3 points** on 15 hard games |
| [SWE-Game, v3 2026-10-07](https://arxiv.org/abs/2609.33678): 247 tasks from 41 Godot games, porting to Unity included | Brief to game: best 50.4 of 100. Judging behaviour: code checks 92.6 % balanced accuracy, a vision model watching video 78.4 %. Judging looks: the vision score **tracked humans well (0.829)** |
| [GameLogicBench, v3 2026-12-19](https://arxiv.org/abs/2609.21562): 72 Godot tasks, rules checked at every tick | Best 52.8 %. Tests that had not been tried against deliberately broken solutions let wrong work pass |
| [3AGameFactory-GameBench, 2026-12-02](https://arxiv.org/abs/2612.01413): 60 tasks, four engines | Good single assets do not guarantee a game that works once they are put in it |

The screenshot evidence conflicts: no gain in Unity, clear gains in Godot. So a picture is a check we keep for the
person and for visual tasks. It is not a cure. Vision models may rank **looks**. They should not decide **behaviour**.

## 3. Open-source projects

### 3.1 Skills, studios and frameworks

| Project | Licence (file opened) | Activity | Class | What to take |
| :-- | :-- | :-- | :-- | :-- |
| [Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) | [MIT](https://github.com/Donchitos/Claude-Code-Game-Studios/blob/main/LICENSE) (yes) | 44.9k stars. [1.3.0, 2026-11-09](https://github.com/Donchitos/Claude-Code-Game-Studios/commits/main) | PORT, small parts | The one-page brief idea, the skill-test spec and rubric in `studio-tests/`, and one rule: a visual task is not closed until it was launched and a screenshot kept |
| [godogen](https://github.com/htdt/godogen) | [MIT](https://github.com/htdt/godogen/blob/master/LICENSE.md) (yes) | 8.0k stars. [Last commit 2026-11-21](https://github.com/htdt/godogen/commits/master) | INSPIRE for our engines; PORT only if we add Godot or the web | **It has no Unity or Unreal guide.** `engine-guide` covers Godot, Bevy, Babylon.js, three.js and HTML. Worth copying is the shape of a guide: stack, build commands, headless capture, traps that fail silently. Also a stated asset budget and a question before the first paid call |
| [OpenGame](https://github.com/leigest519/OpenGame) | [Apache-2.0](https://github.com/leigest519/OpenGame/blob/main/LICENSE) (yes; Google, Qwen and OpenGame notices) | 3.7k stars. [Last commit 2026-09-03](https://github.com/leigest519/OpenGame/commits/main), links only | INSPIRE | `agent-test/debug-skill`: a growing list of verified fixes. Its benchmark code is still "released soon". It is a fork of a coding CLI, too large to carry |
| [Epic's Unreal skills plugin](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin) | [MIT, Epic Games](https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin/blob/HEAD/LICENSE) (yes) | 2.3k stars, no releases | PORT | The working rules in `skills/unreal-mcp/SKILL.md`: discover first; run dependent calls and changes to the same asset one after another (independent calls may overlap); save before **and after** bulk work, since edits "are not always undoable"; stop on anything but explicit success; if a result looks wrong, check whether play mode is on. "Always stop play mode before editing" is a good rule, but it would be ours, not Epic's |
| [GameFactory-3A](https://github.com/OpenDCAI/GameFactory-3A) | [Apache-2.0](https://github.com/OpenDCAI/GameFactory-3A/blob/HEAD/LICENSE) (yes; OpenDCAI). Its models and assets keep their own terms | About 2.0k stars. [Commits to 2026-12-28](https://github.com/OpenDCAI/GameFactory-3A/commits/main) | INSPIRE now; PORT single files after reading them | **The nearest open project to our engine list**: adapters and API notes for UE5, Unity, Blender, Godot and three.js, used by a coding agent. No Maya, and no story bible is described. Its code was not read here. Check each model it calls |
| [loreSystem](https://github.com/bivex/loresystem) | [MIT](https://github.com/bivex/loresystem/blob/HEAD/LICENSE) (yes; MythWeave Chronicles) | 0 stars. [Last commits 2026-06-26](https://github.com/bivex/loreSystem/commits/master) | INSPIRE | A lore database for games with an MCP server and consistency checks. No engine link and no citations found. Shows the idea is not empty ground. Its entity list is a useful cross-check for the game spec |
| [Unity's agent plugin](https://github.com/Unity-Technologies/unity-agent-plugin) and [skills](https://github.com/Unity-Technologies/skills) | [Unity Companion License](https://unity.com/legal/licenses/unity-companion-license) (yes) | 775 and 1.4k stars | AVOID in our code. The user may install it | See hazard 1 |
| [AutoUE](https://github.com/Pluto156/AutoUE) | [Apache-2.0](https://github.com/Pluto156/AutoUE/blob/HEAD/LICENSE) (yes; copyright line left as a template) | 28 stars, 8 commits | INSPIRE | [Its paper](https://arxiv.org/abs/2603.07106) shows fixed patterns and parameter tables are what make generated PCG graphs valid: without them node creation fell from 100 % to 79.6 %. Its game scores come from an LLM judge, so discount them |
| [ChatDev](https://github.com/OpenBMB/ChatDev) | [Apache-2.0](https://github.com/OpenBMB/ChatDev/blob/HEAD/LICENSE) (yes) | 35.0k stars. 2.0 on 2026-01-07 | INSPIRE | Now a general agent platform. Nothing about engines |
| [MetaGPT](https://github.com/FoundationAgents/MetaGPT) | [MIT](https://github.com/FoundationAgents/MetaGPT/blob/HEAD/LICENSE) (yes) | 71.9k stars. Last news 2025-03-10 | INSPIRE | Documents as the contract between steps. Looks quiet |
| [GameGPT](https://arxiv.org/abs/2310.08067) | no code found | Paper, 2023, revised 2025-09 | INSPIRE | Nothing to port |
| [GDD to Unity templates](https://arxiv.org/abs/2509.08847) | no code found | Paper, 2025-09 | INSPIRE | Parse the design into a typed spec before any code. We already hold the typed spec |

**What the two big studio projects learned.** This is the most useful evidence in the section.

- Claude-Code-Game-Studios ships 49 agents and 75 skills. Its
  [own blind test](https://github.com/Donchitos/Claude-Code-Game-Studios/blob/main/README.md) set 30 documents in 58
  minutes against one brief in 0 minutes. Two blind reviewers and a human playtest ranked the heavy path **last**: "the extra 29
  documents bought traceability, not a better game." It also says its Godot, Unity and Unreal routes are "not yet
  shown".
- Godogen [removed](https://github.com/htdt/godogen/blob/master/CHANGELOG.md) its planner, scaffolder and hooks on
  2026-07-02, leaving one published skill, and has two since 2026-11-19. It keeps only what an agent cannot work out alone: engine
  traps, capture recipes and asset tools.
- [SkillsBench](https://arxiv.org/abs/2602.12670) agrees. Curated skills raised pass rates from 33.9 to 50.5 %, and
  focused skills of at most three modules beat exhaustive bundles. Tasks given four or more skills gained about half as
  much. Skills an agent wrote for itself did not replace curated ones.

Traceability is what an author wants from us, though. The lesson is not to drop it. It is to get it free from the bible
we already hold, and never to generate thirty documents to earn it.

### 3.2 Benchmarks and test harnesses

| Project | Licence (file opened) | Activity | Class | What to take |
| :-- | :-- | :-- | :-- | :-- |
| [CraftBench-UE](https://github.com/ramenvr/craftbench-ue) | [MIT](https://github.com/ramenvr/craftbench-ue/blob/HEAD/LICENSE) (yes). Epic's own files stay under the Unreal EULA | 5 stars. [Released 2026-09-22](https://github.com/ramenvr/craftbench-ue/commits/main) | PORT | **The best harness to copy.** Task package, replay of the saved work into a fresh project, then build, run and asset checks. A task is admitted only if the reference passes and the untouched project fails. The repository goes further: each plausible *wrong* answer must fail, for its own reason. Heavy: UE 5.8 on Windows only, about 6 GB a graded run. The other tools were never covered, so Unity, Blender and Maya need our own runners |
| [CEGame](https://github.com/ZexDong/CEGame) | [MIT](https://github.com/ZexDong/CEGame/blob/HEAD/LICENSE) for its own evaluation code (yes); game assets and upstream code excluded | 3 stars, 5 commits, 45 tasks out | PORT, small parts of the evaluator | The only multi-engine harness found with Unity **and** Unreal: a hidden evaluator plays the game with real input to the ending, then quits and reopens the save. Its playtest skill is not mentioned on the repository page, so its release is UNVERIFIED |
| [GameLogicBench](https://github.com/NJU-LINK/GameLogicBench) | [MIT](https://github.com/NJU-LINK/GameLogicBench/blob/HEAD/LICENSE) (yes); tasks are a separate repository with mixed terms | 6 stars, 4 commits | INSPIRE | Rules checked on every tick, and tests proved against broken solutions. Godot only |
| [GameDevBench](https://github.com/waynchi/gamedevbench) | [Apache-2.0](https://github.com/waynchi/gamedevbench/blob/HEAD/LICENSE) (yes; copyright line a template) | 174 stars. [Last commit 2026-10-19](https://github.com/waynchi/gamedevbench/commits/main) | PORT the runner, not the tasks | Confined solver, hidden ground truth, fail closed. It uses bubblewrap, so Linux only. The tasks derive from other people's tutorials: do not ship them |
| [GameCraft-Bench](https://github.com/tongxuluo/gamecraft-bench) | [Apache-2.0](https://github.com/tongxuluo/gamecraft-bench/blob/HEAD/LICENSE) (yes; copyright line a template) | 221 stars. [Last commit 2026-10-22](https://github.com/tongxuluo/gamecraft-bench/commits/main) | PORT, small parts | Replayable input traces as evidence that a build plays. A fetch script that can keep to CC0 art |
| [open-game-eval](https://github.com/Roblox/open-game-eval) | [MIT, Roblox](https://github.com/Roblox/open-game-eval/blob/HEAD/LICENSE.txt) (yes) | 82 stars | INSPIRE | Report "all five tries pass" beside "one try passes" |
| [UnityBench-Mini3D](https://github.com/Unity-China/UnityBench-Mini3D) | **none found** (404) | 9 stars, 2 commits | INSPIRE | The paper's milestone design. The repository holds a README and pictures; the tasks are not out |
| GameEngineBench (`Nitrode-Research/GameEngineBench`, from a search result) | Paper says its own code and tests are MIT; **the page is a 404** | unknown | INSPIRE | Test the client's world as well as the server's |
| [pcg_benchmark](https://github.com/amidos2006/pcg_benchmark) | README says MIT; **no LICENSE file in the repository** | 31 stars | INSPIRE | Level checks by solver: is there a path, can it be finished |

### 3.3 Scene and level generation

| Project | Licence (file opened) | Activity | Class | What to take |
| :-- | :-- | :-- | :-- | :-- |
| [SceneSmith](https://github.com/nepfaff/scenesmith) | [MIT](https://github.com/nepfaff/scenesmith/blob/HEAD/LICENSE) (yes) | 674 stars. [Last commit 2026-05-20](https://github.com/nepfaff/scenesmith/commits/main) | INSPIRE | Order of work: rooms, furniture, wall, ceiling, small objects; a designer and a critic; physics checks. [Its results](https://arxiv.org/html/2602.09153v1): 1.2 % collisions, 95.6 % stable, 71 objects a room. **It recommends 45 GB of GPU memory or more** for the full pipeline, so almost no author's PC runs it. Its 3D models carry their own terms |
| [Holodeck](https://github.com/allenai/Holodeck) | [Apache-2.0](https://github.com/allenai/Holodeck/blob/HEAD/LICENSE) (yes) | 587 stars. Pinned to Unity 2020.3.25f1 | INSPIRE | The model states relations ("against the wall", "facing the door"); a solver finds positions. macOS and Ubuntu only |
| [LayoutVLM](https://github.com/sunfanyunn/LayoutVLM) | **none found** (404) | 184 stars, 7 commits | AVOID the code | Same idea, from the paper only |
| [SceneCraft](https://arxiv.org/abs/2403.01248) | no official code found | Paper, 2024 | INSPIRE | Relation graph first, Blender script second |
| [Word2World](https://github.com/umair-nasir14/Word2World) | [Apache-2.0](https://github.com/umair-nasir14/Word2World/blob/HEAD/LICENSE) (yes; copyright line a template) | 69 stars. Windows only, one old model provider | INSPIRE | **The nearest open project to our idea**: story, then characters and tiles, then a playable 2D map, with playability fed back. It writes the story itself; we start from the author's |
| [Forking Garden](https://arxiv.org/html/2605.01245) | no code found | Paper, 2026-05, 16 players | INSPIRE | Maps rises and falls in the story to threat, goals and rewards. **Mixed but encouraging:** several players felt the story's direction in the difficulty; others saw no difference. The run-time difficulty changes were mostly not noticed. The one small study that supports our idea |

The shared lesson: **the model says what goes near what; code decides the coordinates and proves the result.**

## 4. Commercial tools: one line each

| Tool | What it is on 2026-12-28 | Where our story-first angle differs |
| :-- | :-- | :-- |
| [Ludus AI](https://ludusengine.com/llms-full.txt) | In-editor agent for Unreal 5.5 to 5.9; Pro 25 USD a month | Builds what you type. Its site mentions no story or world feature |
| [Aura](https://www.tryaura.dev/) | Builds and playtests in Unreal 5.4+ and Unity | A strong builder. We should feed one like it, not race it |
| [Coplay](https://www.coplay.dev/) | **Ended**: "Coplay is now part of Aura and services have ended" | Its open `unity-mcp` lives on, maintained by Aura (hazard 3) |
| [Bezi](https://www.bezi.com/) | Unity and now Unreal; reads design documents and keeps specs; [Pro 20 USD](https://www.bezi.com/pricing) | The closest rival on "does the build match the design". It reads documents; we hold checked, cited facts |
| [Unity AI](https://unity.com/products/ai) | Beta. Assistant by credits; its page says CLI, MCP server and plugin are "all free to use". See `unity.md`: the older MCP server is deprecated | Tied to Unity and to code and assets |
| [Epic Developer Assistant](https://forums.unrealengine.com/t/the-epic-developer-assistant-ai-powered-developer-assistant-for-unreal-engine-5-6/2659525) | Epic's documentation and C++ helper (2025-09). The 5.9 editor also has a [panel that hosts outside agents](https://dev.epicgames.com/documentation/unreal-engine/unreal-mcp-in-unreal-editor) | Knows the engine, not the game |
| [Promethean AI](https://www.prometheanai.com/) | Finds and places a studio's own assets; Unreal first | Asset search. A bible entry could be the query |
| [Scenario](https://www.scenario.com/) | Style-trained image, video, 3D and audio; API and MCP; from 15 USD a month | A supplier for the asset step, not a rival |
| [Novelcrafter](https://www.novelcrafter.com/) | Writing tool with a Codex; own keys and local models | Same root as us. No game output mentioned |
| [Sudowrite](https://www.sudowrite.com/) | Drafts prose from a Story Bible | Writes the prose, which we refuse to do. No game output mentioned |
| [articy:draft X](https://www.articy.com/en/articydraft/feature-list/) | Not asked for, but the true neighbour: entities, flow and dialogue with Unity and Unreal export | It stores what a designer types. It offers AI-assisted barks and dialogue and a search for broken references. No interview, no citations, no story-fact checks and no building mentioned |

## 5. Hazards

1. **Unity's official skills cannot be ported.** The Companion License covers Unity-dependent work only, forbids use "to
   develop a competing product or service", and hands Unity the rights in derivative works (version 1.4, 2024-10-29, sections 1 and 3). No builder session should
   copy or paraphrase them. Whether we may even *recommend* them inside a product near Unity AI is a question for
   counsel.
2. **The first-party servers changed the ground, but "vendor first" is not a rule for all four tools.** Epic ships an
   experimental MCP server with **no authentication** and an MIT plugin. Unity ships a CLI route. Autodesk ships a Maya
   server (Tech Preview, 2027.3) that needs an open window and a click for each script. Blender Lab's server runs
   generated code unguarded. The reference roadmap names only community bridges. Use the vendor's route for Unreal and
   Unity, and our own small typed runner for Maya and Blender, as `maya.md` and `blender.md` advise.
3. **`unity-mcp` belongs to a company that sells a rival product, and Unity's terms may not allow it.** The code is MIT
   and very active ([10.4.0, 2026-12-27](https://github.com/CoplayDev/unity-mcp)). But the
   [Unity Terms of Service](https://unity.com/legal/terms-of-service) (updated 2026-11-16), section 17.2(ff), bar
   reaching an Offering through an agent or MCP server "unless such access is via Authorized Agentic Access", meaning an
   interface Unity operates or designates. The Unity CLI is named; this bridge is not. Do not make it the default, or
   recommend it, before counsel or Unity answers.
4. **An agent marks its own homework generously.** It writes a checker that shares its mistakes, finds hidden tests, or
   sees a fault in its render and moves on. Verification must be code we wrote, outside its workspace.
5. **Template copyright lines.** Several Apache-2.0 files name no owner. The grant is probably still good. Record it as
   it stands in the manifest and credit the repository.
6. **Benchmarks carry other people's work.** Tasks come from tutorials and public projects with mixed licences. Port
   harness code; write our own tasks.
7. **Named design theories.** Confirmed: the README of Claude-Code-Game-Studios names MDA, Self-Determination Theory, Flow
   and Bartle's player types. Our
   `tests/unit/framework-names.test.ts` guards wording for story frameworks only. Extend its list before any ported
   text lands.
8. **Cost.** 7 to 42 USD for one solved Unreal task with the top two setups, at list price. Weaker, cheaper models start at
   about 3 USD but solve far fewer. A confirmed "at most" before each run, as the
   product does today, is required, not a nicety.

### Where this contradicts the reference roadmap

| It says | The evidence says |
| :-- | :-- |
| Compile, feed errors back, five retries | Unity runs that fail to compile are about 2 % of all runs. Loop on **runtime tests** instead |
| Agents assemble a lit, playable level by month 7 | Scene construction is the weakest Unity skill. Promise a **graybox** level laid out by code |
| Coding agents for C++, Python and Blueprints alike | Use C++ for behaviour. Limit Blueprint to small graphs and settings |
| A vision model judges the gameplay | It can rank **looks** (0.829 against people) but is clearly worse than code at **behaviour** (78 against 93 %). Use it to file notes, never to pass a gate |
| A pipeline of cooperating specialist agents | Godogen removed its pipeline. Claude-Code-Game-Studios still ships 49 agents but its own test ranked the heavy path last. One agent, few skills, hard checks |
| "Autopilot playtesting" closes the quality loop | It does raise scores (14 to 24 points in CEGame-Bench, 14.6 in Play2Code), so build it early. It finds broken and unfinished. No evidence that it finds dull |

## 6. What this means for the roadmap

**Build order and scope**

1. **Promise a vertical slice, never a game.** One level, one to three mechanics, a few characters, all from the bible,
   single player. Leave out networking, large projects and tuned balance: those are the measured cliffs.
2. **Add a "canon to spec" step first.** Turn bible entries into a typed game spec, each line citing its entry and
   version. This is ours alone and needs no engine. Rules 1 and 2 of `docs/ROADMAP.md` carry over unchanged.
3. **Keep planning documents to one page.** The brief is generated from the bible. Everything else is traceability by
   link, not another document.

**How agents work**

4. **One agent per task, few skills.** At most three modules a skill. Start from Epic's working rules (MIT). Write our
   own traps for Unity, Unreal, Blender and Maya: Godogen's cover none of them, only its layout is worth following. Every skill needs a with-and-without test or it does not ship.
5. **Layout is code.** The agent proposes relations; a solver places; code checks overlap, floating parts, reach and
   scale. The author moves things after that.
6. **Unreal: C++ for behaviour, Blueprint for data and wiring, editor Python for scenes.** C++ needs a compiler on the
   author's machine, so check for one first and say so plainly.
7. **Unity: go through the engine, and do not let the agent hand-edit scene YAML.** Read results back from the engine too. Plan a small
   index of GUID links between scripts, prefabs and scenes.
8. **No mouse-and-keyboard control** as a route to any feature.

**How we know it worked**

9. **Port CraftBench-UE's shape into one harness contract, with a runner for each tool.** Package a task, run the agent in a confined copy,
   replay only the saved files into a clean project, then check: it builds; it behaves in play mode; the assets hold
   what they should. The reference must pass; the untouched project and a few deliberately wrong versions must fail. Add
   CEGame's test for the slice as a whole: play from start to ending, quit, reopen the save. Do this **before** the first engine
   feature, not in a hardening phase.
10. **Write 30 to 40 "canon to engine" tasks of our own.** Example: "the Lantern Keeper is afraid of water" must produce
    a character whose path avoids water, proved by a test. We found nobody who measures this today. Report one-try and all-tries
    figures, cost and time.
11. **Run a playtest-and-repair pass before the author plays.** It has the best measured gain here. Then **treat automatic
    scores as gates against broken builds only.** Quality is the author's verdict after playing. Put a
    "play it and tell me" round at the end of every build phase, and feed that back, not the checklist.
12. **Keep an evidence pack for each accepted build**: test log, input replay, screenshots, cost, and which bible
    versions it came from.
13. **Re-measure each quarter.** Scores on one benchmark went from 41 to 76 in three months. Limits here should be
    settings with a date, not architecture.

**Positioning**

14. Say "from your world to a playable first level", not "makes your game". Let Aura, Bezi, Unity and Epic be the hands.
    Be the memory they lack: feed them through MCP as well as driving them.

## 7. Honest limits to write into the plan

- An agent cannot be trusted to say it is done. The engine says so, then the author does.
- Even the best setup misses about four in ten milestones on hard Unity work, and most complete games cannot be finished.
- A full gameplay mechanic built in Blueprint failed about two times in three. Small Blueprint tasks do far better.
- Multi-player code, large projects and game balance are not safe promises in 2027.
- Blender output needs a check for loose parts, scale and origin every time. Maya ability is unmeasured.
- No tool here has been shown to score fun reliably. No tool here has shown that a story bible makes a better game. We must test that with people.

## 8. Could not verify

- UnityBench-Mini3D's licence. No LICENSE file was found and the tasks are not released.
- GameEngineBench's repository. The name came from a search result and the page is a 404. The paper says MIT.
- Any licence for LayoutVLM. pcg_benchmark has only a README claim.
- Whether CEGame-Bench's playtest skill is really published, and whether SWE-Game's code is.
- What GameFactory-3A's adapters contain and which of its models may be used commercially in the EU.
- Official code for SceneCraft, GameGPT, GDD-to-Unity and Forking Garden. None was found; it may exist.
- Last-commit dates for AutoUE, Holodeck, LayoutVLM, Word2World, ChatDev and MetaGPT.
- The GameCraft-Bench website shows a lower best score (68.4) than its README (75.9). The README is taken as newer.
- Which of Claude-Code-Game-Studios' skill files quote named design frameworks. Its README does; the files were not read.
- Whether the Epic Developer Assistant is free, and exactly which editor versions hold it.
- Prices for Aura and Promethean AI, and higher tiers for Novelcrafter and Sudowrite.
- Any study of story-derived games against prompt-only games. None was found. Forking Garden (16 players) is the nearest.
- All benchmark figures are the authors' own. None was reproduced here.

## Verification

*Second pass, 2026-12-28, by a separate reviewer told to refute the report.*

**Re-checked at the source.** The figures, searched for in the full text of the benchmark papers of section 2 and of Unity
Insight, SkillsBench, SceneSmith, Forking Garden and AutoUE. The LICENSE files of every PORT entry, and of OpenGame, both Unity repositories, CEGame,
GameLogicBench, GameFactory-3A and loreSystem. The Unity Companion License and Terms of Service. Epic's skill text and
MCP page. Godogen's file list, change log and commits. The README of Claude-Code-Game-Studios. The Roblox table. This
repository's framework-name list and roadmap rules.

**Held up.** Nearly every benchmark figure, every PORT licence, and the main conclusion: compiling is not the problem,
behaviour and wiring are.

**Corrected**

| Was | Now |
| :-- | :-- |
| Port Godogen's engine traps | It has no Unity or Unreal guide. INSPIRE for us |
| Epic's rules: "one call at a time", "stop play mode before editing" | Epic allows independent calls to overlap, and says to check play mode when a result looks wrong |
| Forking Garden: players "mostly missed the adaptation" | Several felt the story's direction. The run-time difficulty was what went unnoticed |
| `unity-mcp` "stays usable" | Unity's terms, section 17.2(ff), may bar it |
| Vendors' own servers first, everywhere | Only Unreal and Unity. The Maya and Blender official servers do not fit unattended work |
| "The automatic score" barely tracks people | That was a programmatic checklist. A vision score of looks and a trained reviewer both did much better |
| Blueprint gameplay fails two times in three | Only for full mechanics. All Blueprint tasks: 62.9 % pass |
| Godogen "was down to two skills" | It went to one published skill in July and two in November |
| articy does not check | It has a search for broken references, and AI-assisted dialogue |
| pcg_benchmark licence "not opened" | There is no LICENSE file |

**Added.** CEGame-Bench, SWE-Game, GameLogicBench and 3AGameFactory-GameBench. GameFactory-3A, the nearest open project to our
engine list. loreSystem, which weakens "nobody else does this". The rule that deliberately wrong versions must fail. A
playtest-and-repair pass.

**Not re-checked.** The LICENSE files of ChatDev, MetaGPT, AutoUE, Holodeck, SceneSmith and Word2World (none is ported).
OpenGame's inner folders. Prices for Scenario, Novelcrafter and Sudowrite, and the Promethean AI and Epic Developer
Assistant rows.
