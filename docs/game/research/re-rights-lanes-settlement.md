# Learning from games: one rule table, one storage rule, one install rule
*Researched 2026-12-28. A dated record, not maintained.*

This settles the points where `re-law.md`, `game-re-tools.md`, `rea.md`, `game-dissection.md` and `local-data-layer.md` disagree. It is research for the owner and for counsel. It is not legal advice. **[COUNSEL]** marks a point a lawyer must answer. Numbers marked *ours* are product choices, not law.

## 1. The answer in short

1. **Commercial games: play and write notes. Nothing else ships in v1.** The EU's top court backs this route for the program, even where the licence limits the purpose, as long as the player stays inside acts the licence covers. **A US appeal court held the opposite, as a matter of contract, on the same facts** (section 4.8). So this is a strong EU position, not a worldwide one.
2. **REA never opens someone else's commercial game.** It runs on the author's own game first. Permitted and open-source games follow after one owner decision.
3. **Anything encrypted or protected is refused for every target, the author's own game included.** The app has no field for a key.
4. **"Data files are safe because they are not code" is wrong.** Copyright, the database right, the licence and a data-mining ban can each still bite.
5. **An official mod kit is not a free pass.** All three kit licences we read (Bethesda, Larian, Valve) limit the kit to making mods or to non-commercial use.
6. **Storage: tables in the same PostgreSQL**, behind a second row-security lock, with their own key and no routine backup. Not a second database.
7. **Install: the user's own machine downloads REA, at our prompt, from the public registry, with a pinned hash.** It is not inside our installer.
8. **One owner decision is needed before any of this is built.** D57 today covers own works and works out of copyright. Its words are "Third-party copyrighted works wait for counsel". Permitted, open-source and CC0 games are third-party copyrighted works too. So opening them changes D57; it does not just read it.

## 2. Conflicts settled

| Question | What the reports said | Ruling |
|---|---|---|
| Whose loose data files may be read by the app? | `game-re-tools.md`: anyone's, with a rights statement. `re-law.md`: not others' games | **Own games now; permitted and open after the owner decides; commercial waits for counsel.** D57 is a decided rule and wins |
| Is a "stated lawful ground" enough? | `rea.md`: yes. `re-law.md`: no | **No.** A closed list of bases only. Free text never unlocks an act |
| Unencrypted containers of a commercial game | Data tier after counsel, against lane D refuse | **Counsel, refused until then** |
| Names and strings from a commercial binary | Unclear | **Refuse in v1.** It spoils the clean position of case C-406/10, para 61 (section 4.2) |
| Where evidence is kept | `re-law.md`: its own database file. `local-data-layer.md`: no second database | **Same PostgreSQL, walled off** (section 5) |
| How REA arrives | Bundle, download or user install | **App-prompted download by the user's machine** (section 6) |
| Does play need a rights statement? | `re-law.md` lane A open to all; `game-dissection.md`: D57 does not cover it | **A short statement (three fields), and the owner's decision adopting this table** |

## 3. The matrix

**ALLOW**: may ship once the owner adopts this table. **OWNER** (owner decision): the law looks workable, but D57 as written sends these to counsel, so the owner must amend it first; refused until then. **COUNSEL**: refused until a named counsel sign-off is recorded. **REFUSE**: no switch, no override.

| Act | Own game | Written permission | Open source | Public domain | Commercial |
|---|---|---|---|---|---|
| Play and take notes | ALLOW | ALLOW | ALLOW | ALLOW | **ALLOW** [a] |
| Screenshots and video | ALLOW | OWNER, if the permission says so | OWNER, asset licence checked [e] | ALLOW [f] | **COUNSEL** [b] |
| Loose plain-text files | ALLOW | OWNER | OWNER [e] | ALLOW [f] | **COUNSEL** [c] |
| Official mod kit, editor or data dump | ALLOW, engine terms apply | OWNER | OWNER [e] | ALLOW [f] | **COUNSEL** [d] |
| Unencrypted container data | ALLOW | OWNER | OWNER [e] | ALLOW [f] | **COUNSEL** [c] |
| Metadata names and strings | ALLOW, own assemblies | OWNER | OWNER [e] | ALLOW [f] | **REFUSE** [g] |
| Decompiled code | ALLOW, own assemblies only [h] | OWNER, if the permission names it | OWNER, but read the source instead | ALLOW [f] | **REFUSE** [g] |
| Saves | ALLOW | OWNER | OWNER | ALLOW [f] | **COUNSEL** [i] |
| Encrypted or protected | **REFUSE** [j] | **REFUSE** [j] | **REFUSE** [j] | **REFUSE** [j] | **REFUSE** [j] |

Sources for the cells:

- **[a]** Software Directive [Arts 1(2), 5(3), 8](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32009L0024); [SAS Institute, C-406/10](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406), paras 40, 48, 59, 61, 62 (decided on Directive 91/250, whose text 2009/24 replaced; Art 10 carries references over); [Bulgarian Copyright Act](https://www.ciela.net/svobodna-zona-normativi/view/2133094401/zakon-za-avtorskoto-pravo-i-srodnite-mu-prava) Art 71(2).
- **[b]** InfoSoc Directive [Art 5(2)(b)](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32001L0029); Bulgarian Act Arts 25(1)(2), 25(2), 26е. See 4.6.
- **[c]** Database Directive [Arts 3, 7, 8](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:31996L0009); DSM Directive [Art 4](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0790); the game's licence. See 4.1, 4.4 and 4.7.
- **[d]** The kit's own licence. See 4.7.
- **[e]** The project's licence, code and assets read apart. Each may differ. A copyleft licence lets us read and learn. It does not let us copy text into our product (house rule 7).
- **[f]** Almost no video game qualifies. The Act protects a work for the author's life plus 70 years (Art 27), or 70 years after release for a program owned by an employer (Art 28а). This row is for old board and card game rules, and for works given up under [CC0](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en). "Abandonware" is commercial. D57's death-year fields decide for old works. **They cannot admit a CC0 work by a living author**, and the planned database check (`docs/patterns/ROADMAP.md`, 8.5a) demands death years. The owner's decision must add CC0 by name, or this row covers old works only.
- **[g]** Software Directive Art 6(1) and 6(2); SAS, paras 43 and 61.
- **[h]** The author's own build only. The engine runtime, paid plugins and publisher code are other people's (`re-law.md`, Unity terms). Use the source project where there is one.
- **[i]** The save belongs to a program that others own, and reading it can break the licence. Baldur's Gate 3 bars any program that "mines or otherwise collects information or data from or through the Game" beyond normal display ([clause 4(f)](https://store.steampowered.com/eula/1086940_eula_0)).
- **[j]** InfoSoc Art 6(1) and (3); Bulgarian Act Art 97(6) and (7); [17 USC 1201](https://www.law.cornell.edu/uscode/text/17/1201). For the author's own game the law is not the reason. We refuse because a key field would work on anyone's game, and InfoSoc 6(2) looks at what a tool is made and sold for. Make an unencrypted build.

Five rules sit above the table:

1. The **strictest** cell wins when a game mixes targets (own game, paid plugin inside).
2. Online play, a server and other people's data are out of scope for every column.
3. Anti-cheat present means no tool runs, for every target.
4. A duty not to look (an NDA, a studio job) overrides every ALLOW.
5. An employee's game is the employer's. The Act says so for programs unless agreed otherwise (Art 14). That is **written permission**, not own game.

## 4. The primary texts

EU texts were read from the EU Publications Office on 2026-12-28. The links go to the same documents on EUR-Lex.

### 4.1 Item and stat tables: the database right

| Text | What it says |
|---|---|
| [Directive 96/9](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:31996L0009), Art 7(1) | A right for a maker who shows "qualitatively and/or quantitatively a substantial investment in either the obtaining, verification or presentation of the contents" |
| Art 7(2)(a) | Extraction is a transfer of all or a substantial part "to another medium by any means or in any form" |
| Art 7(5) | No "repeated and systematic extraction" of small parts against normal use |
| Arts 8(1), 15 | A lawful user may take insubstantial parts "for any purposes whatsoever"; a contract against this is void |
| Arts 10, 11 | 15 years, renewed by substantial new investment. EU makers only |
| Bulgarian Act, Arts 93б–93з | The same right. Art 93е(5) voids contrary terms. Art 93з gives fifteen years |
| [British Horseracing Board, C-203/02](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62002CJ0203) | "Obtaining" means seeking out "existing independent materials". It does **not** cover "the resources used for the creation of materials" |
| [Football Dataco, C-604/10](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0604) | Copyright in a database needs originality in selection or arrangement. The skill of creating the data does not count |
| [Directmedia, C-304/07](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62007CJ0304) | Copying by hand from the screen can still be extraction |
| [Ryanair, C-30/14](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62014CJ0030) | If neither right applies, Arts 8 and 15 do not apply either, so the contract may set the limits |

**Our reading [COUNSEL].** A studio invents its item stats. That is creating data, so the database right probably does not attach. This is not a win. Under Ryanair, the licence can then forbid copying, and the user has no Article 8 shield. The names and descriptions in the same table are ordinary text with ordinary copyright. **So: keep the shape of a table ("cost roughly doubles each tier"), never the table.**

### 4.2 The program: Software Directive 2009/24

| Article | Words | Effect here |
|---|---|---|
| 5(3) | A lawful user may "observe, study or test the functioning of the program in order to determine the ideas and principles which underlie any element of the program **if he does so while performing any of the acts of loading, displaying, running, transmitting or storing the program which he is entitled to do**" | The play lane. The condition matters: it covers ordinary playing, not opening files |
| 6(1) | Decompiling only where "indispensable to obtain the information necessary to achieve the interoperability of an independently created computer program" | Learning a design is not this. It is not the only door: a lawful buyer may decompile to fix errors ([Top System, C-13/20](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62020CJ0013)), and DSM Art 4 reaches Art 4(1)(a) and (b) of this directive (4.4). Neither is safe ground for studying a rival's design |
| 6(2)(a), (c) | The result may not be "used for goals other than" interoperability, nor for a program "substantially similar in its expression" | Bars our purpose directly |
| 8 | Contract terms against Art 6 or Art 5(2) and (3) "shall be null and void" | A licence cannot ban studying by play |

**SAS answers most of the "commercial purpose" worry.** WPL held a Learning Edition whose licence allowed only non-production use. The national court found WPL's acts fell outside that licence (para 48). The court still held that the owner "may not prevent, by relying on the licensing agreement" the finding of ideas and principles, if the user does acts the licence permits (para 59). It rested on WPL having no access to source code: it "merely studied, observed and tested" (para 61). The ruling itself (para 62) still asks for "acts covered by that licence" and no infringement of the owner's exclusive rights. **Three cautions [COUNSEL]:** the US result was the opposite (4.8). SAS is about a program. A game is also pictures, sound and story ([PC Box, C-355/12](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62012CJ0355), para 23). And ideas are free, but the look of the game is not.

**The most game-specific ruling is [Sony v Datel, C-159/23](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62023CJ0159)** (17 October 2024), which the first version of this report left out. The directive protects only the source and object code; a program's functions are not protected (paras 37, 38), and nor is the variable data it puts in memory (para 52). That helps "rules are free". It decides nothing about contract, protection measures, or the game's text and art.

### 4.3 Protection measures: InfoSoc 2001/29, Art 6

- Art 6(1) bars circumvention by someone who knows or should know. Art 6(2) reaches tools and **services** that are (a) marketed for circumvention, (b) of only limited other commercial use, or (c) mainly designed for it. Art 6(3) counts "encryption, scrambling or other transformation" as a measure.
- Bulgaria: Art 97(6) fines a person who **intentionally**, and without the right to, removes or "otherwise gets around" a measure. Art 97(7) reaches those who offer tools and services for it, under the same three tests.
- **The product could be exposed, not only the user.** A general file reader does not obviously meet the three tests. An unpacker for a protected format, or a key field sold for games, comes much closer. That is why there is no key field, no unpacker for a protected format and no help text on one.

### 4.4 Data mining: DSM Directive 2019/790, Art 4

- Art 4(1) allows copies for text and data mining of works lawfully accessed. It reaches the database right and parts of the software right.
- Art 4(3) ends it where the owner "expressly reserved" the use "in an appropriate manner, such as machine-readable means in the case of content made publicly available online". Recital 18 accepts contract terms in other cases.
- Art 7(1) voids contrary contracts for Arts 3, 5 and 6. **It does not list Art 4.** So a ban can hold.
- Bulgaria, Art 26е(2): covers copying works, adapting programs and extracting databases. Art 26е(4): for works offered with electronic access, a ban works **only** if set by technical means the software can recognise. Whether a licence clause on a store game is enough is **[COUNSEL]**.
- **Is a ban in plain words enough? Courts are moving.** Hamburg's higher court held on 10 December 2025 that a plain-language ban on a website was not machine-readable in 2021 (*Kneschke v LAION*, 5 U 104/24, read in [commentary](https://legalblogs.wolterskluwer.com/copyright-blog/laion-round-2-machine-readable-but-still-not-actionable-the-lack-of-progress-on-tdm-opt-outs-part-1/), not in the judgment). The Advocate General in [C-250/25, *Like Company*](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62025CC0250) (3 November 2026, points 148 and 149) would accept plain words where current machines can understand them. We found no judgment yet. Both concern web content, not an installed game.
- CD PROJEKT RED has made such a reservation in words (4.7).

This is the best legal route for reading a commercial game's plain files by machine. It is untested for games, so it stays shut.

### 4.5 Bulgaria: what is at stake

- **Is the text current?** The [Ciela site](https://www.ciela.net/svobodna-zona-normativi/view/2133094401/zakon-za-avtorskoto-pravo-i-srodnite-mu-prava) says it is up to date to State Gazette 116 of 23 December 2026. Its copy of the Act lists SG 70 of 20 August 2024 as the last change. One search for a 2026 bill found none. UNVERIFIED.
- Art 97(1)(9): copying, storing or otherwise using programs in breach of the Act brings a fine; the scale reads 1,000 to 10,000 leva for a person and 2,000 to 20,000 for a company, and rises to 3,000 to 30,000 for a repeat within a year. Bulgaria has used the euro since 1 January 2026. Lev fines still in a law are converted at 1.95583 ([Euro Introduction Act](https://elhovo-rs.justice.bg/upload/136279/%D0%97%D0%B0%D0%BA%D0%BE%D0%BD%20%D0%B7%D0%B0%20%D0%B2%D1%8A%D0%B2%D0%B5%D0%B6%D0%B4%D0%B0%D0%BD%D0%B5%20%D0%BD%D0%B0%20%D0%B5%D0%B2%D1%80%D0%BE%D1%82%D0%BE%20%D0%B2%20%D0%A0%D0%91.pdf), Art 11(2) and § 5(1)): about €511 to €5,113, and €1,023 to €10,226 (our sums).
- **Criminal Code Art 172а(1)**: a person who "records, reproduces, distributes… or uses in any other way" another's protected work without the consent the law requires faces **one to six years in prison** and a fine up to 10,000 leva. Minor cases go to fines under the Act (Art 172а(6)). **Art 172а(2), new in 2023, gives the same penalty to a person who builds or runs an information system, or provides an information society service, in order to commit such acts and for gain.** That is the paragraph closest to a software supplier. It needs that purpose, and ours is the opposite; the refusals help show it. Art 319а punishes unlawful access to an information system, and Art 319б unlawful copying of data in one, each with up to six years where the case is not minor ([Criminal Code, Ciela](https://www.ciela.net/svobodna-zona-normativi/view/1589654529/nakazatelen-kodeks)). `re-law.md` names 172а and 319а but did not read them. How they apply is **[COUNSEL]**. They are reason enough to keep the defaults strict.

### 4.6 Screenshots kept as private evidence

- The game's pictures are protected in their own right. A screenshot is a copy.
- InfoSoc Art 5(2)(b) lets states allow copies "by a natural person for private use and for ends that are neither directly nor indirectly commercial". Bulgaria uses it in Art 25(1)(2), and Art 25(2) excludes programs. **A studio making a product does not fit those words.**
- The quotation rule (Art 24(1)(2)) is for criticism or review. It is not made for a private file.
- Licences differ. Baldur's Gate 3 allows capture "solely for personal, non-commercial use" ([clause 4(b)](https://store.steampowered.com/eula/1086940_eula_0)). Minecraft lets players create and share screenshots ([usage guidelines](https://www.minecraft.net/en-us/usage-guidelines)).

**Default until counsel answers: a pointer, not a copy.** The author keeps pictures in their own folder. The app stores a time or file name and the author's own words about it. It does not import, read, show or send the picture. Own-game captures may be imported.

### 4.7 Real licences, read 2026-12-28

| Licence | Clause | What it means |
|---|---|---|
| [CD PROJEKT RED User Agreement](https://regulations.cdprojektred.com/en/user_agreement), updated 10 August 2026, in effect from 9 September 2026 | Don't "reverse engineer… decompile, or disassemble… unless we expressly allow that… or it is allowed by the applicable law". Don't "reproduce, extract, or otherwise use our Games and Services… for the purposes of text and/or data mining". "Don't use them commercially" | A written data-mining reservation. No to every file act |
| [Creation Kit](https://store.steampowered.com/eula/1946180_eula_0) (Bethesda) | Use "solely for the purpose of creating and developing Game Mods". All use is limited to "personal non-commercial use" with the game, or mods Bethesda approves for its own paid store | An official editor, **not** open to commercial design study |
| [Starfield](https://store.steampowered.com/eula/1716740_eula_0) | "for the sole purpose of playing the Game" | Same |
| [Baldur's Gate 3 toolkit terms](https://baldursgate3.game/bg3-fan-content-terms/), 31 July 2025 | The toolkit "solely for the purpose of creating Mods for the Game" | Same |
| [Baldur's Gate 3 licence](https://store.steampowered.com/eula/1086940_eula_0) | No data mining programs, no memory reading (4(f)); no commercial purpose (4(d)). We found no reverse-engineering clause | A licence can shut the data door without the words "reverse engineer" |
| [Elden Ring](https://store.steampowered.com/eula/1245620_eula_0) (the licence is Bandai Namco's) | "personal, noncommercial use"; no decompiling; no use "for purposes for which it is not designed" | Same |
| [Minecraft](https://www.minecraft.net/en-us/eula) | Owners may "play around with it and modify it"; no commercial use of what Mojang made. The [Microsoft agreement](https://www.microsoft.com/en-us/servicesagreement/) (30 September 2026) bars decompiling and reverse engineering its software, except where copyright law expressly permits it (8.b.ii) | Friendly to mods, not to commercial use |
| [Factorio](https://www.factorio.com/terms-of-service) | "own personal use"; commercial use of its assets needs consent. We found no reverse-engineering clause. The game has a public [`--dump-data`](https://wiki.factorio.com/Command_line_parameters) switch | The softest case for counsel to test first |
| [Paradox](https://legal.paradoxplaza.com/eula) | "for your non-commercial use"; mods "for non-commercial purposes" | Plain-text files, still non-commercial |
| [Steam](https://store.steampowered.com/subscriber_agreement/), 10 September 2026 | Personal, non-commercial use; no reverse engineering except where the law allows (2.G) | Sits on top of each licence |
| Valve's own editors and SDK (same Steam agreement, 2.C) | May be used "however you wish, but solely on a non-commercial basis"; commercial use: contact Valve | A third official kit that is not open to us |

**Pattern:** every commercial licence here limits commercial use in some way. SAS protects study by play against that. Nothing we found protects reading files against it.

### 4.8 United States

- **Play study can breach a contract.** In [SAS v World Programming](https://eff.org/files/2021/10/14/sas_v._wpl_ca4-opinion_10-24-2017.pdf) (4th Circuit, 24 October 2017) the same Learning Edition, the same company and the same conduct as the EU case lost. The court held that analysing the product "to learn how it worked in order to better recreate its functionality" broke both the ban on reverse engineering and the "non-production purposes" limit. Never opening the source code did not help. The full judgment, with a trebled award that also rested on state trade law, was $79,129,905. It vacated the copyright ruling as moot. The case is about a rival copying a whole product under North Carolina law, and an EU licence may not carry over. But it means the play lane is **not** safe everywhere [COUNSEL]. Two defaults follow: cards carry ideas across games, never "recreate this game"; and a US user sees a plain notice that a licence may forbid even this.
- [17 USC 1201(f)](https://www.law.cornell.edu/uscode/text/17/1201) allows circumvention only for the "sole purpose" of making programs work together.
- [37 CFR 201.40](https://www.ecfr.gov/current/title-37/section-201.40), the current exemptions: (b)(19) covers games whose servers were shut down, and preservation by libraries and museums. (b)(4) and (5), text mining, are for non-profit higher education and exclude programs. (b)(18) is good-faith security research. **None covers learning a design.**

## 5. Storage ruling

**Same PostgreSQL. A walled set of tables. No second database file.**

| Test | Separate file | Same PostgreSQL, walled |
|---|---|---|
| Stops evidence reaching the design room's model calls | Only if code never opens it: the same import rule is still needed | Import rule **and** a database lock |
| A card and its review commit together | No, two stores | Yes |
| Migrations, row security, encryption, purge, tests | A second set to build | Existing ones |
| Kept out of backups | Yes | Yes, `--exclude-table-data` ([pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html)). **Mind the quotes: see step 5** |
| Deleted for good | Delete the file | Delete the rows and their key. The old key row stays in dead space and the write-ahead log until PostgreSQL reuses them, so this is not instant erasure either |
| Looks separate to an outsider | Better | Weaker. Say plainly it is a logical wall [COUNSEL] |

What to build:

1. **Tables** in `prisma/schema/evidence.prisma`, every name starting `Evidence`: `EvidenceStudy`, `EvidenceDeclaration`, `EvidenceItem`, `EvidenceRun`, `EvidenceKey`. The finished `ConceptCard` is **not** one of them.
2. **A second lock.** Beside `workspace_isolation`, each carries a RESTRICTIVE policy `evidence_room` that passes when the transaction setting `app.evidence_room` is `open`, **or the role is not `app_user`**. Without that second term, a purge or migration run by a table owner who is not a superuser sees no rows (we tried it). It is also the pattern `book_scope` already uses. The cost: this lock binds only code inside `runInWorkspaceContext`. A query made through `runWithoutRls` or the plain client goes past it, so the import guard must cover those too. One function, `runInEvidenceRoom`, sets it. A design-room query that names the table by mistake reads zero rows.
3. **Its own key.** One data key per study, in `EvidenceKey`, wrapped like the workspace key. Deleting a study deletes its key. This needs a change to the encryption layer, which today seals a listed column with the workspace key alone. **There is a precedent to copy**: `src/lib/export/file-seal.ts` gives each export file its own key, kept in an encrypted column. A study's text sealed the same way, as one document per item, avoids touching the shared layer. The price is that the tables' text fields are then opened by evidence code and not by the Prisma extension, which bends the house rule on calling the primitives; that needs a stated exception. Decide between the two before the first migration.
4. **No foreign key from the design room into the evidence room.** `ConceptCard.studyRef` is an opaque random id. Following it needs the evidence room.
5. **Left out of** the daily dump, the pre-migration dump, the workspace export, the bible bundle, the project text folder, word search, the vector store and any sync. The page must say: "Evidence is not backed up. Your cards are."
   - **The pattern to use is `--exclude-table-data='"Evidence"*'`.** We ran it. `'Evidence*'` is folded to lower case and `'"Evidence*"'` treats the star as a letter. Both match nothing, print no error, and **put the evidence in the dump**. The dump test must look for a planted marker.
   - Going back to a pre-migration dump also loses every study. Say so before a restore.
6. **Large raw files are never rows.** Extracts, REA's own bundles and own-game frames sit in one app folder outside the game project, named by random id, and are deleted by the retention job. REA's settings and scratch folders point there too.

**The rule: nothing from the evidence room reaches the design room's model calls.** Three proofs, one per layer:

| Test | What it proves |
|---|---|
| `tests/guards/evidence-room-stays-off-the-design-model-path.test.ts` | From the import graph: no model seam but `src/lib/game/evidence/model-seam.ts` reaches the evidence repository. Every module that names an `Evidence` table is on a listed census with a reason. Only `concept-card-gate.ts` stands on both sides. Model it on `comments-stay-off-the-model-path.test.ts` |
| `tests/integration/evidence-room-isolation.test.ts` | Plants a marker in every evidence column, runs every design-room model feature against the fake provider, and finds the marker in no request. Also: a normal workspace transaction reads zero evidence rows |
| Entries in the existing censuses | Archive coverage (left out, with the README sentence), `privacy-sinks`, the encrypted-field list, row-security coverage, the research egress index |

The guard is the main proof. The database lock is the backstop. Do not ship either alone.

**The evidence room's own model calls** (v1): the author's own notes on any game, and text from the author's own game. Never a commercial game's code, text or picture.

## 6. Install ruling for REA

REA 7.2.0 is MIT. The tarball carries its dependencies inside: 6,898 of its 11,551 paths are under `node_modules` (listing read 2026-12-28). It needs Node 22.23.4 or later in 22, 24.22.1 or later in 24, or 26.12.1 or later, which our app must supply. One is `openpgp` 6.3.3, LGPL-3.0-or-later. REA loads it only to check a signature on an optional Hopper download (package `dist/process/DetachedPgpSignature.js`), which we never start.

| Route | Who hands over the copy | Duties | Ruling |
|---|---|---|---|
| **A. In our installer** | We do | Keep REA's `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/`, `third_party/`. For `openpgp`: a prominent notice, the GPL and LGPL texts, a way to swap in a changed version, terms that do not forbid reverse engineering to debug that change, and the library's source or an offer of it (LGPL 3, sections 4(a), (b), (d) and, for some consumer devices, (e)). Notices for the GCC and MinGW parts of the Windows helper. We also become the visible supplier of a reverse-engineering tool | **No** in v1 |
| **B. Our server mirrors it** | We do | The same as A | **No** |
| **C. The app offers it; the user's machine fetches the official file from the npm registry** | The registry | A clear prompt naming the tool, version, licence and link. Check SHA-512 before unpacking. Keep all licence files. Offer removal. Whether prompting is "providing" a tool under InfoSoc 6(2) or Art 97(7) is **[COUNSEL]**; REA has uses other than circumvention, and its disclaimer refuses them | **Yes** |
| **D. The user installs it alone** | The registry | Point to a folder. Accept only version 7.2.0 with the known file hashes | **Yes**, as a second way in |

- **Pin:** `sha512-cI5q3PhNHIhvpKtY3tqkIDcdfo79S2gcM3xtzzkkz1YYqEyfk7uvu20niLCqvMqyS4Eel03cEfxzg3xj8Ku4pg==`, 51,118,834 bytes, about 210 MB unpacked. We downloaded it again and the hash matched. Refuse any other file. No automatic update. No `npm install`, no `rea setup`, no Hopper, Ghidra or Frida.
- Do not strip `openpgp` out of the package. The hash would no longer match, and we would be handing over a changed copy.
- **If the owner later wants route A**, the LGPL is not a blocker. `openpgp` is a separate, replaceable file, which is the easy case. The cost is notices, a source offer and one clause in our terms. Our own licence text must not contradict it [COUNSEL].
- Offer the download only from the own-game study page, never from a play study.

## 7. What a developer builds

### 7.1 The declaration

Two forms. Code picks by basis.

| Field | Play study | File or REA study | Rule |
|---|---|---|---|
| `title`, `version`, `platform`, `store` | Yes | Yes | Encrypted. Version required: patches change games |
| `basis` | Yes | Yes | `OWN_WORK`, `WRITTEN_PERMISSION`, `OPEN_SOURCE`, `PUBLIC_DOMAIN`, `OBSERVE_ONLY`. No "other" |
| `lawfulCopy` | Yes | Yes | Must be true |
| `noDuty` | Yes | Yes | Must be true |
| `rightsHolder` | – | Yes | Me / my company / someone else. "Someone else" cannot be `OWN_WORK` |
| `thirdPartyParts` | – | Yes | List or "none". Those folders are skipped |
| `permission` | – | Permission only | Who, date, acts granted from a tick list, end date |
| `codeLicence`, `assetLicence` | – | Open only | SPDX id each, plus the file they were read from |
| `deathYears` | – | Public domain | D57's own check. For CC0: the notice's address |
| `termsReadOn`, `termsBarAnalysis` | – | Yes | Date; yes / no / not stated |
| `protection`, `antiCheat`, `online` | – | Yes | The answer beside what the scan found. **The stricter wins** |
| `files` | – | Yes | Path and SHA-256 of each. A changed hash makes the declaration stale |
| `country` | Yes | Yes | Bulgaria, other EU, US, other. Unlocks nothing. Outside the EU the play study shows the notice of 4.8 |

Wording for a play study: *"I bought or was given this game properly. I will write what I see and do, in my own words. I am not bound by a job or an agreement that stops me studying it."*

Wording for a file study: *"I, or my company, own this game, or its owner has given permission for exactly the acts I ticked. The files listed are not protected against reading. I have listed the parts that belong to others."*

Below both: *"Inkquisitor records your answer. It cannot check it. It does not tell you that something is allowed by law."*

**Never print:** legal, safe, cleared, copyright-free, clean-room certified.

### 7.2 Refusal codes

All 403 or 409 in `details.reason`, each worded on its own. No workspace setting overrides one.

| Code | When |
|---|---|
| `RIGHTS_BASIS_MISSING` | No declaration |
| `RIGHTS_BASIS_MISMATCH` | "Own work" held by someone else |
| `RIGHTS_ACT_NOT_ALLOWED` | The matrix says REFUSE for this basis and act (names both) |
| `RIGHTS_AWAITS_OWNER` | An OWNER cell not yet opened |
| `RIGHTS_AWAITS_COUNSEL` | A COUNSEL cell with no sign-off |
| `PERMISSION_OUT_OF_SCOPE`, `PERMISSION_EXPIRED` | The act is not ticked, or the date has passed |
| `DECLARATION_STALE` | A file's hash changed, or the version did |
| `COPY_NOT_LAWFUL`, `DUTY_NOT_TO_LOOK` | An answer was no |
| `TARGET_PROTECTED`, `TARGET_PROTECTION_UNKNOWN` | Encryption, DRM or a protected format found; or the scan could not tell. Unknown is refused |
| `TARGET_ANTI_CHEAT`, `TARGET_ONLINE`, `TARGET_CONSOLE_IMAGE` | Found or declared |
| `ASSET_EXTRACTION_REFUSED` | A request to save models, pictures, sound or text for use |
| `TOOL_NOT_VERIFIED` | REA's hash or version is not the pinned one |
| `CARD_SHAPE_INVALID` | A field missing, too long or unknown |
| `CARD_HOLDS_CODE` | Code or file paths in the card |
| `CARD_COPIES_WORDS` | Shares a run of words with the evidence |
| `CARD_NAMES_SOURCE` | Holds a title, studio, place, character or item name |
| `CARD_HOLDS_TABLE`, `CARD_NOT_REVIEWED` | Holds copied numbers; the expression questions are unanswered |

The matrix itself is **one typed constant**, `RIGHTS_MATRIX[basis][act]`, with each cell's state and source. Every act calls one function, `assertActAllowed`. A test walks all 45 cells and compares them with this table.

COUNSEL cells open only through a reviewed code change. **The installed app cannot read a sign-off file**: it has no git history and no `docs/` folder. So copy the whole pattern of `PATTERNS_RELEASED`, not just its brief. The cell's state is a constant in `RIGHTS_MATRIX`. A unit test refuses a commit that opens a COUNSEL cell unless `docs/launch-reviews/game-study-review.md`, read as committed, holds counsel's sign-off for that cell and nothing counsel reviewed has changed since (see `src/lib/launch/pattern-release.ts`). Never an environment variable, a setting or a file on the user's disk.

### 7.3 What is logged

Audit rows hold ids, codes and counts only: `GAME_STUDY_DECLARED` (basis, country), `GAME_STUDY_RUN` (act, tool version, file count, outcome), `GAME_STUDY_REFUSED` (code), `GAME_CARD_ACCEPTED` or `_REFUSED` (gate code), `GAME_STUDY_DELETED`, `REA_INSTALLED` and `REA_REMOVED` (version, hash of the tool). **Never** the game's name, a studio's name, a file name or a file's hash: a public file's plain hash names the game. Logs and error reports follow the same rule.

### 7.4 Retention (*ours*, for counsel to confirm)

| Item | Kept | Then |
|---|---|---|
| Raw extracts, REA scratch output | End of the run; 24 hours at most after a crash | Folder deleted; swept at each start |
| REA bundle and code excerpts, own game | 30 days after the last run | Deleted |
| Own-game frames and recordings | 30 days, or when their last card is decided, if sooner | Deleted |
| Pointers to the author's own pictures | With the study | With the study |
| Play notes, declaration | Until the author deletes the study | Rows and key deleted; the audit rows stay |
| Accepted cards | As any bible entry | – |

DSM Art 4(2) lets mining copies stay only "as long as is necessary". The short clocks fit that.

### 7.5 What a finished card may hold

| Field | Bound (*ours*) |
|---|---|
| `playerGoal`, `inputs`, `rule`, `feedback`, `loop`, `resources`, `failure`, `whyItWorks` | 300 characters each, the author's words |
| `numbersAsShape` | Words such as "costs rise faster than income". No list of values |
| `confidence` | Observed / worked out / guess |
| `openQuestions` | Up to 5 |
| `studyRef`, `studiesBehind` | An opaque id; how many different games support it |

It never holds a quote, name, screenshot, code, file path, exact table, or the title of the game. It may say "seen in one game". The author can open the study to see which.

### 7.6 The gates, in order

1. **Shape.** Strict schema. No free extra field.
2. **Code.** Refuse braces with semicolons, declarations, hex addresses, paths, namespaced names.
3. **Copied words.** Build an index of the study's evidence with `buildBookTextIndexYielding` in `src/lib/research/query-egress.ts` and refuse a shared run of 4 words with at least 2 content words. The author's own notes are left out of the index, or honest cards would fail. Quotes and extracted text are in it.
4. **Names.** Refuse any whole-word match, folded, with the declaration's title, studio and publisher, and names the author marked or the tool found. A name that is also a plain word ("Hunter") is a warning the author must confirm.
5. **Numbers.** Refuse more than 3 numbers that also appear in the evidence.
6. **Expression questions.** Three yes or no answers: does it copy the look, the exact pieces and sizes, or the story and characters? Any "yes" goes back to edit.
7. **One-game warning.** A card behind which there is one game says so. From the fifth accepted card out of one game, the page warns: "Most of this design now comes from one game."
8. **The author accepts**, one card at a time. Never in bulk. It becomes a new bible version naming the card (rules 1 and 2).

If the index could not be built in full, the card is refused, as the research check does. That builder stops at 4,000,000 characters (`INDEX_TEXT_MAX_CHARS`). A large own-game extract can pass that, and then **every** card of the study would be refused. Index only the items a card cites, or cap what a study keeps. A pass reads "No overlap found with your study". It never reads "original". Overlap with other games, trade marks and patents always reads **not assessed**.

## 8. One page for counsel

| # | Question | Default until answered |
|---|---|---|
| 1 | Does studying a bought game by play, for our own commercial product, stand on Art 5(3), Art 71(2) and SAS, given the "non-commercial" licences? What of a user in the US, or a licence under US law, after *SAS v WPL* (4th Cir. 2017)? | EU: play notes on. We think yes. US: on, with a notice; no "recreate this game" |
| 2 | Does that reach the parts of a game that are not a program (story, levels, look)? | Ideas and structure only. No expression in a card |
| 3 | May a studio keep screenshots or clips of a commercial game as private evidence? Does Art 26е help? | Pointer only. No import |
| 4 | Are invented item and stat tables outside the database right (BHB), and does the licence then bind (Ryanair)? | No automated reading; no tables in cards |
| 5 | Is a licence clause a valid reservation under DSM Art 4(3) and Art 26е(4) for a store game? | Treat every ban, and silence, as a reservation |
| 6 | May the app read plain-text files or an official dump of a commercial game where the licence has no such ban? Test with Factorio and Paradox | Refused |
| 7 | May an official mod kit be used for commercial design study without the owner's consent? | Refused |
| 8 | Is reading one's own save file a use the licence can bar? | Refused |
| 9 | Do Criminal Code Arts 172а (paragraph 2 above all), 319а and 319б reach any act we allow, or our company as supplier? | Every COUNSEL cell shut |
| 10 | Is a prompt to download REA, or a file reader we write, "providing" a tool under InfoSoc 6(2) or Art 97(7)? | Route C, own-game page only |
| 11 | Is unencrypted but unusual packing (Ren'Py archives, a scrambled index) a protection measure? | Treated as protected |
| 12 | What proves "own work" and "written permission", and does a wrong statement by the user protect us? | Declaration kept, no claim of protection |
| 13 | For an own game: which parts of the engine and plugins may be decompiled with it? | Own assemblies only |
| 14 | Are a logical wall, short clocks and unbacked evidence enough? How long should a declaration be kept as proof? | As section 5 and 7.4 |
| 15 | Is the screen wording fair, and may we ever say "clean room"? | Wording of 7.1. Never "clean room" |
| 16 | Which pending changes to the Bulgarian Act matter here? | Text as of SG 70/2024 |

## 9. What this means for the roadmap

1. **Add one owner decision**: "How a game may be studied". It adopts section 3, amends D57 for permitted, open-source and CC0 games or says no, and confirms that an own game is an "own work".
2. **Order the work**: (a) matrix, declaration, refusal codes, evidence tables and the guard, no tools; (b) the play study and concept cards; (c) plain and unencrypted files of own games; (d) REA for own games; (e) permitted and open games, after the decision. A commercial-file subphase is written but marked blocked.
3. **Build the wall before the first evidence row.** The guard and the integration test land in the first pull request.
4. **Put the size of the key and row-lock work in the plan.** It touches the encryption layer (or takes the `file-seal.ts` route) and two row-security coverage tests that refuse any policy they do not expect.
5. **Add launch gates**: a release test tying any opened COUNSEL cell to counsel's committed sign-off (7.2); REA's pin checked against its record; licence files present.
6. **Tell the owner early** that "reverse engineer game concepts" means play study for other people's games. REA adds exact rules for games the author owns.
7. **The hardening subphase must include**: each of the 45 cells tried through the API; a renamed protected file; a swapped file after the declaration; a REA file with a wrong hash; evidence markers in dumps, exports, logs and model requests; a crash in the middle of a run.

## 10. Hazards

- The user's declaration can be false. It records a claim. It does not make an act lawful, or shield us for certain.
- An open-source game often ships assets under a different licence, or under none. The code licence opens nothing for them.
- The strict play rule cannot be enforced. A user can paste game text into a note. The word check catches only what the study knows about.
- The word check cannot see a close copy in new words, a copied level or a copied look.
- Leaving evidence out of backups means a dead disk loses it. Users will be angry if they were not told.
- **The author's own play notes are the author's words, not copied evidence.** Leaving them out of the backup and of the full workspace export sits badly with D36, which promises the author's data back. Better: split them from copied material and carry the notes in both. The owner should decide (added in verification).
- A pinned REA goes stale and gets no fixes. Each bump repeats the checks. Licences change too: ours is one day's reading.

## 11. Could not verify

- Whether any court has applied BHB or Ryanair to a video game's data tables. We found none in this pass, and did not search case databases.
- The state of the draft bills to change the Bulgarian Act.
- The Bulgarian texts come from a commercial publisher's free copy, not the State Gazette. Translations here are ours.
- The last quarter of the Microsoft agreement was not read. The Bethesda, Larian and Bandai Namco licences were read as Steam shows them. Rockstar's page came back empty.
- The LGPL text was read from the copy inside the REA package; gnu.org did not answer.
- That downloading on the user's machine keeps us clear of every distributor duty. It is the common reading, not a tested one.
- How often the word and name checks would refuse an honest card. Measure it in the first subphase and move the numbers marked *ours*.
- Which of the two per-study key designs in section 5 is cheaper. Neither was tried.
- The Hamburg judgment, and the UK Court of Appeal's last word in SAS v WPL (2013), were not opened.

## Verification

Second pass, 2026-12-28, by a checker told to assume errors. Every source below was opened again.

**Re-read and right:** Software Directive Arts 1, 5, 6, 8; SAS paras 40, 43, 48, 59, 61, 62; PC Box para 23; Database Directive Arts 7, 8, 10, 15; the holdings of BHB, Football Dataco, Directmedia and Ryanair; InfoSoc Arts 5(2)(b) and 6; DSM Arts 4 and 7 and recital 18; the Bulgarian Act Arts 14, 24, 25, 26е, 27, 28а, 71, 93б–93з, 97; Criminal Code Arts 172а, 319а, 319б; the ten licences quoted (Microsoft's in part); 17 USC 1201(f); 37 CFR 201.40(b)(4), (5), (18), (19), as of 22 December 2026. REA 7.2.0: licence file, hash, size, path count, `openpgp` licence, and that it is loaded only in the Hopper check. In this repository: D57, the 4-word and 2-content-word rule in `query-egress.ts`, the comments guard, the row-security tests, the pattern review.

**Changed:**

| Was | Now |
|---|---|
| Play study read as settled | EU only. The US 4th Circuit found a breach of contract on the same facts (4.8). It was missing |
| COUNSEL cells open by a sign-off file | The installed app cannot read one. A code constant plus a release test (7.2) |
| `--exclude-table-data`, no pattern given | Two natural spellings silently dump the evidence. Tried; the working one is given (section 5) |
| The second lock passes only when the room is open | Needs the not-`app_user` term, and does not bind code outside the workspace context |
| Per-study key must change the encryption layer | `file-seal.ts` is a precedent and a second route |
| Public-domain row lets CC0 in under D57 | D57's death years cannot admit it. The owner must add it |
| "None of the other reports named" Arts 172а and 319а | `re-law.md` names both. Art 172а(2), on service providers, added |
| Art 5(3) quoted without its condition; Art 97(6) without "intentionally"; Art 6(2) without its three tests | Added |
| Euro fines unknown | Converted under the Euro Introduction Act |
| Creation Kit: non-commercial only; Elden Ring: FromSoftware's licence | A Bethesda-approved paid route also exists; the licence is Bandai Namco's |
| Sony v Datel, Top System, LAION and the *Like Company* opinion absent | Added where they bear on a ruling |

**Not changed:** the 45 cells, the refusal codes, the storage choice and the install route. None was refuted. The matrix is still a product position, not advice.
