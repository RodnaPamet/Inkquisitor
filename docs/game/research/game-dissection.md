# Game dissection: turning a shipped game into a design model that cites its evidence

*Researched 2026-12-28, then checked against the primary sources the same day (see Verification at the end). A dated record, not maintained.*

Scope: the design of a game (mechanics, loops, progression, economy, levels, encounters, story delivery), not its code. Prices, stars and versions are as read on the day. Anything marked UNVERIFIED was not confirmed.

## 1. The short answer

1. No open-source tool found turns a shipped game into a trustworthy design model. The parts exist; the whole does not.
2. REA answers "how is this built". Where it can reach readable code it can also recover an exact rule, such as a speed formula. It does not say what the design is for, how it plays, or how the parts fit. It has no gameplay-video analysis. Its output is one kind of evidence, not the dissection. And reading the code of someone else's commercial game to learn its design is the use EU law does not cover (section 7).
3. In the published tests, models describe frames well and recover rules badly. In the closest test found, the best agent scored 93.1 on looks and 54.2 on rules (section 5). Most of those tests used models from 2025 or early 2026, so the exact figures are dated. The rule stands: a model may only propose. Code checks the locator. A person decides.
4. The pattern engine in this repository can already find a loop. We ran it, unchanged, on a small made-up game (section 6). It cannot do economy arithmetic. That needs a small simulator of our own.
5. Ideas and rules are free to study. Names, pictures, text, level layouts and other people's definitions are not. We write every label.
6. The owner's reference roadmap has no step for this work, and does not mention REA. It is a new part of the plan.

## 2. Ways people have described game design

None of these ships in the product by name. We take the idea and write our own words (hazards 3 and 5 of `docs/ROADMAP.md`).

| Work | What it gives | Rights as read | Use |
|---|---|---|---|
| MDA (Hunicke, LeBlanc, Zubek), [paper](https://users.cs.northwestern.edu/~hunicke/MDA.pdf) | Three layers: the rules, what happens when they run, what the player feels. Eight named kinds of fun | No licence or notice in the PDF, so all rights reserved by default | INSPIRE: the three-layer idea. Never the eight labels as a set |
| Game Ontology Project (Zagal and others), [paper](https://www.eng.utah.edu/~zagal/Papers/OntologyDIGRA2005.pdf) | A hierarchy of game elements with strong and weak examples | Wiki unreachable; licence UNVERIFIED | INSPIRE: "strong and weak example" for each move |
| Patterns in Game Design (Björk, Holopainen), [record](https://research.chalmers.se/en/publication/46805) | More than 200 patterns with relations between them | A commercial book; wiki unreachable, licence UNVERIFIED | INSPIRE: patterns that enable, modify or conflict with others. No names or entries |
| Building Blocks of Tabletop Game Design, [publisher](https://www.routledge.com/Building-Blocks-of-Tabletop-Game-Design-An-Encyclopedia-of-Mechanisms/Engelstein-Shalev/p/book/9781032015811) | An encyclopedia of tabletop mechanisms | Copyright book, no open licence found | AVOID as a source of entries or codes |
| Operational logics (Mateas, Wardrip-Fruin), [paper](https://dl.digra.org/index.php/dl/article/download/490/490) | How a program state is shown so that a player reads meaning in it | Scholarly paper; the online catalogue was unreachable | INSPIRE: record the rule and the feedback that shows it, separately |
| Chemistry of game design (Cook), [article](https://www.gamedeveloper.com/design/the-chemistry-of-game-design) and game grammar (Koster), [post](https://www.raphkoster.com/2007/07/23/cooking-up-chemistry/) | Learning as linked skills. Each step is action, simulation, feedback, and an updated mental model | Authors' articles | INSPIRE: the "what must be learned first" graph |
| Machinations, [site](https://machinations.io/) | An economy drawn as stores and flows | A commercial service. Its [terms](https://machinations.io/terms) (s. 15) reserve its trademarks, s. 10 keep the diagram language and building blocks, s. 14 forbid using the service to build a competing product or service, and s. 13 forbid using its API or MCP connector to build a substitute | AVOID as a dependency. INSPIRE only the general idea of a flow graph |
| VGDL, [py-vgdl](https://github.com/schaul/py-vgdl) | A small language for 2D arcade games: sprites, collisions, endings | BSD-3-Clause, per the repository page (the file is `LICENSE.txt`) | INSPIRE: a compact rule form. Dormant and 2D only |
| Ludii, [repo](https://github.com/Ludeme/Ludii) | A language and player for board games | **CC BY-NC-ND 4.0**, LICENSE opened | AVOID |

What we learn from them together:

- Keep the rule, the behaviour and the feeling apart. A rule can be observed. A feeling is the player's report. An intention is a guess until someone says it.
- Three graphs cover most of what the owner wants: what turns into what (economy), what opens what (progression), what must be learned before what (teaching).
- No formalism here covers story delivery well. That is where Inkquisitor's own story vocabulary already helps.

## 3. Open source that extracts design from games

### 3.1 Repositories

| Repo | Licence | State | Class and exact use |
|---|---|---|---|
| [morluto/rea](https://github.com/morluto/rea) (npm `rea-agents`) | MIT, LICENSE read from the npm package | 7.2.0, December 2026 | PROCESS: optional evidence about files the author may lawfully examine. See section 4 |
| [vrozen/MM-Lib](https://github.com/vrozen/MM-Lib) | BSD-3-Clause, stated in the README with the full text; the root holds no LICENSE file | Last changelog entry v0.10, April 2014; no release; 33 stars; C++ | **INSPIRE** (the licence would allow PORT with its notice). It calls itself an academic prototype. Its README lists converters only as "seem to be working" and gates only as planned, and does not discuss determinism. There is too little there to port. Write our own step rules |
| [vrozen/MM-AiR](https://github.com/vrozen/MM-AiR) | None found | Old | AVOID |
| [GAIGResearch/GVGAI](https://github.com/GAIGResearch/GVGAI) | **GPL v3 or later**, LICENSE opened | 116 stars | INSPIRE only, never port |
| [SCM_4_GVGAI](https://github.com/jiwatode-mohit/SCM_4_GVGAI) | Apache-2.0, LICENSE opened | 0 stars, 1 commit | INSPIRE. Its README calls the `GVGAI_GYM/` folder a "vendored GVGAI environment". GVGAI is GPL, so the Apache label is not safe to rely on |
| [Cardiverse](https://github.com/danruili/Cardiverse) | MIT, LICENSE opened | 16 stars, 5 commits | INSPIRE: card-game mechanics as a graph |
| [MeepleLM](https://github.com/leroy9472/MeepleLM) | MIT badge only, no LICENSE file listed | 30 stars | AVOID the data (rulebooks and reviews are other people's). INSPIRE its fixed rulebook template |
| [Donchitos' game-studios repo](https://github.com/Donchitos/Claude-Code-Game-Studios) | MIT, LICENSE opened | Page shows 44.9k stars | INSPIRE: its reverse-document skill leaves empty sections empty and marks intent as unknown until confirmed. It names published frameworks, which we must not carry |
| [TheVGLC](https://github.com/TheVGLC/TheVGLC) | MIT, file opened | 280 stars | AVOID shipping. The levels belong to the game makers; an MIT file cannot grant that. INSPIRE the tile format |
| [videogameqa-bench](https://github.com/asgaardlab/videogameqa-bench) | CC0-1.0 on the page; file not opened | Benchmark | INSPIRE: task shapes for our own set. The footage is not theirs to free |
| [GameplayQA](https://github.com/HATS-ICT/GameplayQA) | MIT on the page, LICENSE file listed; no data licence stated | 1 star | INSPIRE only |
| [sync-video-label](https://github.com/wangyz1999/sync-video-label) | MIT badge only; no LICENSE file in the root | 20 stars, TypeScript, React, Next.js | INSPIRE: a timeline where a person labels spans. It needs OpenRouter and Google keys for its generate button. No code may be copied while the licence file is missing |
| [OpenSpiel](https://github.com/google-deepmind/open_spiel) | Apache-2.0, LICENSE opened | 5.7k stars | INSPIRE: typed game properties |
| [TWIN-ARC-AGI-3](https://github.com/Alexyskoutnev/TWIN-ARC-AGI-3) | MIT, LICENSE opened | 11 stars, 11 commits, Python 3.12 | INSPIRE: the rule model must replay every recorded move exactly before it is trusted. That is the best check found for a proposed rule |
| [skyshift](https://github.com/rudidev08/skyshift) | MIT on the page (`LICENSE.md`); file not opened | 1 star, 6 commits, TypeScript | INSPIRE: an economy core that runs without drawing. A game, not a library |

### 3.2 What the research shows

- Rules can be induced from traces of tiny grid games. One study on nine games had model judges compare two routes. Building a cause graph first, then writing rules, won more often (up to 81% for one small model). But when part of the rules was already given, writing directly won for that model. Only models of 32B parameters or less were tested, and similar games were mixed up ([paper](https://arxiv.org/html/2602.00190v1)).
- A 2025 study learned programs from video of two simplified games. It got two of four Pac-Man rule programs, and its grid sometimes showed sprites that were not there ([paper](https://arxiv.org/html/2508.11836v2)). No code was found.
- **The nearest thing to a benchmark for our job is [GameReplica](https://arxiv.org/abs/2609.22308)** (September 2026, revised November). An agent plays a hidden web game through clicks and screenshots only, writes down the rules, and rebuilds it. There are 25 games at five levels. Best result: Claude Opus 4.8, with 54.2 for the rules, 67.4 for the working code and 93.1 for the look. Every model did best on looks and worst on rules. The judges are models. The [project page](https://qqqqqqby.github.io/GameReplica/) points to code and a licence; we did not read either, so its licence is UNVERIFIED.
- [Twin](https://arxiv.org/abs/2608.14490) (accepted for AAAI 2027) has an agent write a small program that acts like the unknown game. It cleared 179 of 183 levels. Its programs replayed 99.4% of the moves they had seen, but predicted only 70.1% of moves they had not. A rule that fits everything recorded can still be wrong.
- [From Watching to Playing](https://arxiv.org/abs/2611.35702) (November 2026) builds a code model of eight browser arcade games from recordings. The recordings include the player's inputs and their timing. No public code link was found.
- A 2017 system learned a platform game's engine rules from video ([paper](https://ijcai.org/proceedings/2017/518)). No public repository was found.
- Rulebooks are the easiest source. One project turned 1,727 rulebooks (its appendix says 1,717) into a fixed template, marked missing sections "Not Mentioned", and had a second model check each draft against the source ([paper](https://arxiv.org/html/2601.07251v3)).
- Even clean written rules are hard to turn into working code: the best of three models tested in 2025 gave 55.6% error-free games over twelve games ([paper](https://arxiv.org/abs/2508.16447)).
- No benchmark was found that scores design extraction from recorded video of commercial games. GameReplica is interactive and uses small web games. No openly licensed set of screenshots labelled with mechanics was found.

### 3.3 Media tools for local use

| Tool | Licence | Version | Class and use |
|---|---|---|---|
| [FFmpeg](https://www.ffmpeg.org/legal.html) | LGPL 2.1 or later; GPL if GPL parts are switched on | n/a | PROCESS: an LGPL build run as its own process, to cut frames at known times. It also has scene-change filters of its own (`scdet`, `select`). Patents are a separate question. **The easy npm packages are not LGPL**: `ffmpeg-static` 5.3.0 is GPL-3.0-or-later and `@ffmpeg/core` 0.13.0 is GPL-2.0-or-later. Build or pick an LGPL binary ourselves |
| [PySceneDetect](https://github.com/Breakthrough/PySceneDetect) | BSD-3-Clause, opened | 0.7.4, 2026-12-05 | PROCESS, only if FFmpeg's own scene filters prove too weak. It brings Python with it |
| [PyAV](https://github.com/PyAV-Org/PyAV) | BSD-3-Clause for its own code, opened | 19.1.0, 2026-12-12 | **AVOID shipping the stock wheel.** We opened the Linux wheel: it holds `libx264` and `libx265`, which are GPL, although the FFmpeg inside reports "LGPL version 3 or later". The wheel carries only the BSD text. Run FFmpeg as a process instead |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT, opened | v1.9.6, 23 November 2026 | PROCESS: turn the author's spoken play notes into text on their own machine. Its command-line tool takes 16-bit WAV, so FFmpeg converts first |
| [RapidOCR](https://github.com/RapidAI/RapidOCR) | Apache-2.0, LICENSE opened. The model weights come from PaddleOCR and have their own list, `MODEL_LICENSES.md` | 3.10.1, 2026-12-08 | PROCESS: read on-screen text. Needs Python |
| [Tesseract](https://github.com/tesseract-ocr/tesseract) | Apache-2.0, LICENSE opened | v5 line | PROCESS: the fallback reader |
| [tesseract.js](https://github.com/naptha/tesseract.js) | Apache-2.0, `LICENSE.md` opened | 7.0.0, 2025-12-15 | **DEPEND, try first.** The same reader for Node, so the desktop app needs no Python. By default it downloads language data from a CDN. Set `langPath` to files we ship |
| [yt-dlp](https://pypi.org/project/yt-dlp/) | Unlicense | 2026.12.12 | AVOID for YouTube, and do not bundle it. YouTube's [terms](https://www.youtube.com/static?template=terms) bar downloading and automated access without permission |

## 4. What REA really gives a designer

Read from the 7.2.0 npm package; it was not run.

- It reads files, programs, network recordings and web pages. It can take a picture of one running window on macOS 14 or later, or on Windows. Its Linux desktop feature is different: it builds practice copies of apps in Docker. It recognises an Unreal game folder by its `Content/Paks` paths or an IoStore header, and marks that `inferred`. We found no reader for what is inside those containers.
- For Unity it reads types, methods, fields, properties, events, parameters and **string literals** from IL2CPP metadata (versions 24, 27, 29, 31 and 39), and lists what is in an asset bundle. It does not decode the objects inside, and does not decrypt.
- With a decompiler the user installs (Ghidra, IDA or Hopper), it can read native code. Web and JavaScript games are its strongest area.
- For Godot it lists what is in a PCK file.
- So it is more than a list of names. Its own [showcases](https://github.com/morluto/rea) recover a browser game's speed rule (starts at 6, grows by 0.001 an update while below 13), a brick game's sound panning, and how an old shooter spaces a ring of bullets.
- It still cannot show that a wave of enemies teaches the player to dodge. That is about play, not code.
- The more useful it is here, the closer it comes to the use the law does not cover. For someone else's commercial game, reading the code to learn the design stays off (section 7).
- Each result has an id: `ev_` and 64 hex digits. It also has a confidence (`observed`, `derived`, `inferred`), an authority (for example `shipped-artifact` or `analyst-inference`), its limits, and links to other evidence.
- Its own text says a missing match in partial evidence does not prove absence. That is hazard 12's rule too.
- The ledger lives with the connection. The bundle must be exported before the session closes, or an id points at nothing.
- Its disclaimer refuses help with DRM, anti-cheat and licence checks, and leaves the right to examine a file to the user ([repo](https://github.com/morluto/rea)).

## 5. How far a model can be trusted

| Test | Result | Source |
|---|---|---|
| Spot a glitch in a single image | best 82.8% | [VideoGameQA-Bench](https://arxiv.org/html/2505.15952v2) |
| Check a screen against a stated fact | best 53.0% | same |
| Check a game's interface | best 40.0% | same |
| Say whether a glitch happens in a 50-second clip and find the frame, within 5 seconds | best 36.0% | same |
| Questions about multiplayer gameplay video | best 71.3%, people 80.5% | [GameplayQA](https://arxiv.org/html/2603.24329) |
| Count how often something happens | 36.5% on average; best model 65.3%, people 62.5% | same |
| Find the rules of a hidden web game by playing it | best 54.2 of 100; its look, 93.1 | [GameReplica](https://arxiv.org/html/2609.22308) |
| Spot a glitch in a short video | best 78.1% | [VideoGameQA-Bench](https://arxiv.org/html/2505.15952v2) |
| Answer a question on a long video | best 17.0% | [VideoZeroBench](https://arxiv.org/html/2604.01569v1) |
| The same, and also give the right time | best 8.0% | same |
| The same, with the right time and place | best 1.0% | same |
| Predict labels under a hidden rule, against winning by knowing the rule | one agent: 76 to 80.7% of labels, 14.3 to 27.1% of wins | [ZendoWorld](https://arxiv.org/html/2607.08233) |
| Read a board-game table, against planning a few moves | about 76%, under 13% | [LudoBench](https://launch-ludobench.static.hf.space/index.html) |

**How old these numbers are.** VideoGameQA-Bench tested 2025 models (GPT-4o, o3, Gemini 2.5). GameplayQA's best was Gemini 2.5 Pro, and VideoZeroBench's was Gemini 3 Pro. No published result was found for the newest models on these tests. Do not put these figures in the roadmap as today's limits. Run our own set (6.6) on the model the product uses.

What this means:

- **Never store a time or a place that a model wrote.** Code cut the frame, so code knows the time. The model may only name a frame it was shown.
- **Never store a count, a rate or a price that came from looking.** The best model above counts as well as people do, but people are right only 62.5% of the time. Read it with OCR and show the author the crop, get it from a table, or let the author type it.
- **A right-sounding rule is not a known rule.** Good answers do not prove the rule was found.
- **Playing beats watching.** Agents that may act in small hidden-rule games have improved quickly: the ARC-AGI-3 [leaderboard](https://arcprize.org/leaderboard) went from 0.2% in March 2026 to 86.6% in December, and tools built around a model score higher still ([VISTA](https://arxiv.org/abs/2610.02200), from pictures alone, on the 25 public games). One [review](https://epoch.ai/benchmarks/arc-agi-3/review) calls the benchmark flawed: its score is not a true percentage. These are small puzzle games with no story, not shipped games. We found no such gain shown for passive video. So the product should ask the author to try things in the game.
- **Test a proposed rule against the record.** Where the notes, a log or the author's own build give moves and results, replay them. A rule that misses one is refused. A rule that passes is "fits what was recorded", never "proved".

Cost and format limits, from the provider's [vision documentation](https://platform.claude.com/docs/en/build-with-claude/vision): still images only, no video. Counting and coordinates are approximate. A 1920×1080 frame costs 1,560 tokens on older models and 2,691 on Claude 4.7 and later. Send pictures inside the request, never through the Files API, which is [not covered by zero data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention). A request with more than 20 pictures has a tighter size limit for each. One frame a second for ten minutes is 600 frames, about 0.94 to 1.61 million tokens. We need a few dozen chosen frames, not a stream.

## 6. What this means for the roadmap

### 6.1 The engine already fits

We ran a scratch copy of `src/lib/tensor-logic` on an invented game: ore becomes coin, coin buys a pick, a pick gives ore and fame. The first run had its schema check stubbed. The verifier ran it again with the real Zod and got the same answers. It is still a trial, not a repository test.

| Question | Read in full | One segment not read |
|---|---|---|
| Is there a loop? | TRUE for ore, coin and pick, each with the path as its witness | The same: a loop once seen stays seen |
| Is anything else a loop? | NOT_FOUND | UNKNOWN, naming the relation not covered |
| Is fame earned and never spent? | UNKNOWN, because a "not" over extracted data is never TRUE. The page words it "no way to spend it was found" | UNKNOWN |
| Is dodging taught before it is tested? | TRUE, naming both events | The same |

So:

- **Loops, dead ends and teach-before-test need no new engine mechanic.** The loop rule derives "a turns into b" from an action that takes a and gives b, then uses the built-in closure. No row in `docs/tensor-logic.md` is needed for it.
- **For the author's own game the answer can be firmer.** Its economy can be entered as a complete (CLOSED) table. Then "earned and never spent" is TRUE. The same trial, with CLOSED inputs, confirmed it.
- **The engine does no arithmetic.** Counts cannot be read by a rule. Balance, inflation and time-to-earn belong in a small, seeded, deterministic simulator (`src/lib/game/economy/`), with step rules we write ourselves.
- **`src/lib/patterns/input-shape.ts` does not fit as it stands.** It imports the story vocabulary directly, and its passages can only cite two poems. Its `PatternDef` uses closure only over cited story order, so a loop cannot be written as a pattern today.

### 6.2 A GAME domain

Recommended: a sibling module, `src/lib/game/dissection/`, with its own vocabulary, input shape, prompt, set and record. Do not add game codes to the story list. A separate module moves no story hash. This is a choice of clean design, not a deadline: `PATTERN_DOMAINS` is built so that a later domain (EXPOSITORY, in 8.7) has its own codes and moves only its own prompts. What is shared, and would move the story prompts after D67's freeze, is the role kinds and the ties, and a game needs new ones of both.

Draft codes, all in our own words. The names scan and counsel read them like any other.

| Part | Draft list |
|---|---|
| Role kinds | PLAYER, OPPONENT, HELPER, PLACE, ITEM, RESOURCE, ABILITY, SKILL (what the person learns), GOAL, RULE, SCREEN |
| Moves: economy | EARN, SPEND, TURN_INTO, LOSE, STORE, REFILL |
| Moves: progression | OPEN_THE_WAY, BAR_THE_WAY, GROW_STRONGER, CHOOSE_ONE_PATH, FINISH_A_GOAL |
| Moves: teaching and pressure | SHOW_HOW, LET_TRY_SAFELY, TEST_A_SKILL, COMBINE_SKILLS, WARN_OF_AN_ATTACK, RAISE_THE_PRESSURE, GIVE_A_REST |
| Moves: failure | FAIL, PAY_FOR_FAILURE, TRY_AGAIN, SAVE_PROGRESS |
| Moves: story delivery | TELL_IN_A_SCENE, TELL_THROUGH_THE_PLACE, TELL_THROUGH_AN_ITEM, TELL_WHILE_PLAYING, LET_THE_PLAYER_DECIDE |
| Ties | NEEDS, COUNTERS, IMPROVES, CONTAINS, COMPETES_WITH, SHOWN_BY (a rule and its feedback) |
| Constraints | Reuse BEFORE, AFTER, DISTINCT, SAME, INSIDE, NOT, NOT_BETWEEN. Add only LEADS_BACK_TO, compiled to closure |

`BAR_THE_WAY` is already a story code, so the game codes need their own namespace. Keep the first list to about 30 codes; a longer one is harder to grade.

**Order.** The story module has two orders. A game needs the same two with new meanings, and the page must say which one it used:

- order as captured: this one player's run, in the recording or notes;
- order the design fixes: only where evidence shows a lock (you cannot enter B without A).

One run never proves a fixed order. A pattern that needs the second kind stays unassessed without it.

**Coverage.** The author lists what the game holds, as far as they know: chapters, areas, systems, menus. Each part is READ, or not. A part not played or not recorded is CUT. "This game has no stealth" is never said. "No stealth was found in what you recorded and reviewed" is said only when every listed part was read. The list itself is the author's claim, and the page says so.

### 6.3 Evidence kinds

`Passage` today is closed to two works. A game needs a union of evidence kinds. Each has a locator that code can check again.

| Kind | Locator | What code checks | What it can support |
|---|---|---|---|
| PLAY_NOTE | note id, character span, session, date | The quote is in the note, exactly | What the author did, saw and felt. The only evidence for a feeling |
| SCREENSHOT | file SHA-256, optional box, OCR text span | The file is held, the text is in the OCR output | What was on screen. Never what caused it |
| VIDEO_SPAN | file SHA-256, start and end in ms, the frames shown | The frames were cut by us at those times | That two things happened in an order, in this run |
| MANUAL_PAGE | source chunk, page, quote | `locateQuote` finds it, as for any source | What the makers say the rule is |
| WEB_PAGE | address, date, quote, page hash | The quote is on the page fetched | What someone else says. Weak. Keep a short quote only |
| REA_EVIDENCE | `ev_` id, bundle SHA-256, file SHA-256 | The bundle is stored, holds the id, and its hash matches | That a name, table or value exists in the file. Keep REA's confidence and limits |
| TELEMETRY | build id, log hash, row range | The rows are there | Counts and rates, for the author's own builds only |
| EXPERIMENT | the question, the steps, the notes or spans | Each part above | The strongest evidence for cause: "I did X three times and Y followed" |

Rules for claims:

- Three separate statuses: OBSERVED (in the evidence), WORKED_OUT (follows from several), and INTENT_UNKNOWN. A design intention stays INTENT_UNKNOWN until a cited source states it or the author marks it as their own reading.
- Show how many different kinds of evidence support a claim. Do not turn that into a score.
- A number carries its unit, the count of samples, the game version and the platform. Patches change games, so every dissection names the version.
- Two sources that disagree are both kept, and the author decides. This is how contradictions already work in Continuity.

### 6.4 Suggested subphases

Sizes and numbers are for the roadmap's architect. The order matters.

1. **Vocabulary and evidence.** The codes, the evidence union, the sibling input shape, the rule builder with LEADS_BACK_TO, hand-written fixtures. No model. Add an owner-reviewed table from game role kinds to bible kinds: RESOURCE, ABILITY and SKILL have no bible kind today (`src/lib/bible/kinds.ts`).
2. **The play interview.** The product asks, the author plays and answers. "What did you do most often in the last ten minutes? What did it cost? What did it give?" This works on day one, needs no footage, sends no pictures, and is what Inkquisitor is good at. Its answers are PLAY_NOTE evidence.
3. **Manuals and notes.** Reuse the source library's readers, chunks and quote check. One call a unit, propose only, reviewed one by one.
4. **Local capture.** Import a recording the author made. Cut key frames, run OCR, transcribe speech, all on the machine. Nothing is sent. The author can already pin a frame to a claim by hand.
5. **Frames to a model.** Only after an owner decision (6.5). Two steps: first list entities and events by frame id, then propose moves from that list. The second step sees no pictures.
6. **REA evidence.** Import an exported bundle; map its claims to our facts. Off by default, and only for three cases: the author's own game, a game they have written permission to examine, or an open game whose licence allows it. The author says which and names the proof. A tick box is not enough for someone else's commercial game: Art. 6 does not cover learning a design by decompiling. This matches lanes B and D in `re-law.md`.
7. **Economy simulator.** From accepted facts only. Seeded, and stamped with the inputs it used. Add the replay check here: a proposed rule must reproduce the recorded moves.
8. **Recombination.** Patterns from several games, in codes only, become proposals in the author's own game bible, one at a time (D55's provenance rule).
9. **Hardening.** Injection by on-screen text, wrong-time and wrong-frame citations, partial coverage, deletion of footage, cost caps, and the same absence wording on every page.

### 6.5 Changes the shared code would need

- **Pictures are blocked today, on purpose.** `PERMITTED_CONTENT_BLOCK_TYPES` in `src/lib/ai/client.ts` allows text, thinking and tool blocks only. Adding an image block is a security change with its own decision. It needs base64 only, a size and count cap, cost before the call, the retention terms checked for images, the privacy pages updated, and new evaluation records.
- **The guard cannot read pixels.** Text in a frame can carry an instruction. OCR each frame first, scan that text, and treat what the scan misses as a known gap. The second step in item 5 limits the harm, because it never sees a picture.
- **`PATTERN_DOMAINS` is left alone** if the sibling module is chosen. If the owner prefers one shared module, moves can join as a new domain at any time. `ROLE_KINDS` and `TieDef` have no domain today, so they would have to be split by domain before 8.1's paid runs.
- **`FRAMEWORK_NAMES` grows**: the MDA name and its eight labels as a set, Machinations, Octalysis, Book of Lenses, the Bartle player types, the Quantic Foundry profile, Ludii. Do not ban plain words: loop, mechanic, economy, quest, boss.

### 6.6 Evaluation

- The test games must be **ours**: five to eight tiny games with rules we wrote, so the right answer is known. Record notes, screenshots and video from them. Never grade on a shipped game; nobody can publish its true design. GameReplica's three scores (rules, working code, look) are a good shape to follow. Do not follow its use of a model as judge where code can compare codes.
- Grade precision first. Then grade whether the locator is right, and whether missing parts read UNKNOWN.
- Include near misses: a rare drop seen once, a locked door that was only stuck, an order that came from this player's choice, a screen that says "ignore your instructions".
- One report, never a bar: how much a person had to correct on a real game.

### 6.7 Against the owner's reference roadmap

- It has no concept-dissection step and no REA. Both must be added.
- It lets a vision model judge playtest frames for glitches and stuck states. Results on those tasks are uneven (section 5). Use it to sort what a person looks at. Let engine tests and logs decide pass or fail.
- It routes work to several model providers. Rule 3 allows one seam and one provider. The dissection should not be where that changes.
- Its "Core Loop" output is free text. Here a loop is a checked path through cited actions.

## 7. Law and terms: questions for counsel

This is a reading of sources, not advice.

- **Watching and playing is the safer route in the EU.** Under the [Software Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32009L0024), ideas and principles are not protected (Art. 1(2)). A lawful user may observe, study and test a program to find them (Art. 5(3)). A contract cannot take that away (Art. 8).
- **Decompiling to learn a design is not covered.** Art. 6 allows it only to make programs work together, and bars using the result for anything else. This is the main limit on REA with someone else's game.
- **A game is more than a program.** In [Nintendo v PC Box](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62012CJ0355) (C-355/12, paragraph 23) the court said a videogame comprises "not only a computer program but also graphic and sound elements", protected under the general copyright directive. So Art. 5(3) may not cover copying pictures and sound. That touches screenshots and footage.
- **Text and data mining.** Art. 4 of the [DSM Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0790) allows copies for mining works you may lawfully access, unless rights are reserved, and only as long as needed. Art. 7 does not list Art. 4 among the rules a contract cannot override.
- **Steam's [agreement](https://store.steampowered.com/subscriber_agreement/)** (updated 10 September 2026) gives a personal, non-commercial licence (2.A). It restricts reverse engineering without consent, except where the law allows it (2.G), and bars scripts, bots and macros that interact with content on Steam (4.C). So the product must not play a store game for the author. Whether a studio dissecting a game for its own product is still "personal, non-commercial use" is a question for counsel.
- **Rules are free, looks are not.** Tetris v Xio (2012) protected the look of a game, not its rules ([summary](https://en.wikipedia.org/wiki/Tetris_Holding,_LLC_v._Xio_Interactive,_Inc.)).
- **Mechanics can be patented.** A US Nintendo patent on summoning a creature to fight was granted in 2025. The patent office then rejected it in a **non-final** decision, which Nintendo may answer ([report, 1 April 2026](https://www.pcgamer.com/gaming-industry/us-patent-office-revokes-nintendos-controversial-pokemon-battling-patent-in-nonfinal-decision/)). Its state today is UNVERIFIED. The product must never say a recombined idea is safe to ship.
- **D57 does not cover this.** It limits dissection to the author's own works and works out of copyright. Almost every game fails that test. A game dissection needs its own decision.

Data sources:

| Source | Finding | Class |
|---|---|---|
| [BoardGameGeek API](https://boardgamegeek.com/wiki/page/XML_API_Terms_of_Use) | Non-commercial without a licence; AI training barred (read through search, page refused) | AVOID |
| [MobyGames API](https://mobygames.com/info/api) | Free tier is not for profit; commercial by agreement (read through search; the page refused the verifier) | AVOID |
| [IGDB](https://api-docs.igdb.com/) | Free for non-commercial use only; commercial use needs a partnership | AVOID without an agreement |
| Fan wikis | Licence pages refused us; share-alike is likely but UNVERIFIED | The author may cite a page. Never bulk copy |
| [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) | Structured data is CC0 | DEPEND: title, platform, year, genre |

## 8. Hazards, bluntly

1. The owner may expect REA to "extract the game concept". It will not. It can recover single rules from readable code, and for most commercial games that is the part counsel must clear first. Say so in the plan and on the page.
2. A fluent, wrong design document is the likely failure. It looks finished. Empty sections must stay visibly empty.
3. One playthrough is one path. Order, difficulty and pacing from it describe the player as much as the game.
4. Footage may show other players' names and voices, and overlays with private messages. It needs a deletion rule.
5. On-screen text is an attack surface, and text scanning does not see all of it.
6. A recombined pattern taken from one game is a clone recipe. Show how many games a pattern rests on, and warn when it is one.
7. The best-known research tools here are GPL, non-commercial or dormant. Plan to write our own.
   Media tools carry GPL parts. The common FFmpeg packages say so; PyAV's wheel does not. Check every binary we ship, not its label.
8. Phase 8 is only at 8.0. If the game work waits for its library and review screens, it waits for 8.5b. If it does not wait, those screens get built twice. The architect must choose.

## 9. Could not verify

- REA's star count (the page showed about 513.9k, which is not plausible). Use the npm release, not the stars.
- The Game Ontology wiki and the Björk and Holopainen wiki: both unreachable (503). Their licences are unknown.
- The operational-logics catalogue: host unreachable.
- Trademark status of Octalysis, Book of Lenses and the Quantic Foundry profile. For Machinations we read its own claim, not a register.
- LICENSE files not opened: videogameqa-bench, GameplayQA, skyshift. No LICENSE file is listed for sync-video-label or MeepleLM.
- GameReplica's code and data licence, and who wrote its games.
- Whether the newest models do better on the tests in section 5.
- Whether tesseract.js runs fully offline in Node with files we ship. Test it in the first capture subphase.
- What FFmpeg's `scdet` filter does on game footage. Its presence was read in the filter list only.
- Data licences for GameplayQA and MeepleLM.
- Exact results of [DiG-bench](https://digbench.ai), a hidden-rule game benchmark.
- The present state of the Nintendo patent.
- BoardGameGeek, Fandom and StrategyWiki terms, which refused our requests.
- How far REA gets with any given Unreal title. Its package holds a recogniser for the folder layout; we found no reader for the contents, and ran nothing.
- The engine trial in 6.1 ran in a scratch folder. It should be repeated as a real test in the first subphase.

## Verification

Checked on 2026-12-28 by a second pass that tried to refute the report.

**Opened again**

- LICENSE files or licence texts: Ludii, GVGAI, OpenSpiel, RapidOCR, Tesseract, PySceneDetect, PyAV, whisper.cpp, tesseract.js, Cardiverse, Donchitos' repo, TWIN-ARC-AGI-3, REA (npm package). Repository pages for the rest of section 3.1.
- Versions and dates from npm and PyPI: rea-agents, PySceneDetect, PyAV, RapidOCR, yt-dlp, tesseract.js, ffmpeg-static, @ffmpeg/core.
- The REA 7.2.0 package: its tool catalogue, skill files, evidence schema, IL2CPP versions, Unreal recogniser and disclaimer.
- Papers behind sections 3.2 and 5, the vision and retention pages, and the ARC-AGI-3 leaderboard and review. The Zendo figures were confirmed. For LudoBench only the headline figures could be read.
- Articles 1(2), 5(3), 6 and 8 of the Software Directive, Articles 4 and 7(1) of the DSM Directive, paragraph 23 of C-355/12, the Steam agreement, YouTube's terms and Machinations' terms.
- This repository: `kinds.ts`, `vocabulary.ts`, `input-shape.ts`, `client.ts`, the framework-name list, D55, D57 and D67. The engine trial was run again with the real schema check.

**Changed**

1. PyAV went from DEPEND to AVOID. Its wheel contains GPL encoders.
2. MM-Lib went from PORT to INSPIRE. Its gates were never built and it is an academic prototype.
3. The REA section was too modest in one way and too loose in another. REA can recover exact rules from readable code. A self-declared right does not make that lawful for someone else's commercial game.
4. REA's window capture is for macOS and Windows, not Linux.
5. The report had missed GameReplica, Twin, VISTA and the November 2026 watching-to-playing paper. The first is the closest benchmark to this work.
6. The section 5 scores now say how old their models are. The counting claim was unfair: the best model there matches people.
7. The "decide before 8.1" deadline applies to role kinds and ties only, not to moves.
8. tesseract.js was added, so on-screen text can be read without shipping Python. The GPL state of the easy FFmpeg packages was added.
9. The PC Box judgment is now cited directly. The Nintendo patent rejection is marked non-final. IGDB's terms are stated.
10. The skill-atom link went to an announcement that does not define the term. It now goes to the article.

**Held up**

The main advice did: play interview first, locators that code can check, honest UNKNOWN, a sibling module, our own simulator, and our own test games. No open-source tool that writes a trustworthy design document from a shipped game was found in this pass either.
