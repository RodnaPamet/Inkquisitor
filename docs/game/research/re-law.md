# Reverse engineering games to learn their concepts: law, contract and the product rules that follow

*Researched 2026-12-28. Checked again against the sources the same day (see "Verification" at the end). A dated record, not maintained.*

This is research, not legal advice. Every point marked **[COUNSEL]** is a question for a lawyer, not a decision.
"Read" means the primary text was opened. "Secondary" means only a report of it was. Translations from Bulgarian are ours.

## 1. The short answer

1. **Game concepts are free to learn.** Rules, mechanics, loops and systems are ideas. EU, Bulgarian and US copyright all leave ideas free.
2. **The way you learn them is not always free.** Watching and testing a game you may run is protected in the EU, and a contract cannot ban it, as long as you stay within the acts your licence covers (*SAS*, ruling 2). **Decompiling a game to learn its design is not covered** by the decompilation right. That right is for interoperability only.
3. **Breaking protection is a separate wrong.** Encryption, DRM and anti-cheat stay protected even when the thing behind them is an unprotected idea.
4. **Contracts differ by country.** A no-reverse-engineering clause is void in the EU against observing and testing. In the US it was upheld.
5. **Patents are the other trap.** A clean-room copy of a patented mechanic still infringes. The product must never say "clear to use".
6. **So the product defaults to observation.** Code reading (REA) is for the author's own games first. Games they have permission for, and open-source games whose licence allows it, come next, **but they need a new owner decision**: D57 (`docs/ROADMAP.md`, 2026-12-27) already limits dissection of story works to the author's own and public-domain works, and says third-party copyrighted works wait for counsel. Everything else waits for counsel.
7. **Two rooms.** A dissection lives in Room 1. The author's project lives in Room 2. Only a short, neutral concept card crosses, after a check and the author's yes.
8. **Outside this track but urgent:** Unity's terms bar AI agents and MCP from its software **except through a route Unity names**. Since 16 Nov 2026 the Unity CLI is that route, for agents the user runs. What stays open is whether we may ship our own Unity plugin (section 7.1).

## 2. EU law

### 2.1 Software Directive 2009/24/EC (read)

Source: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32009L0024>

| Article | What it says | What it means here |
|---|---|---|
| 1(2) | "Ideas and principles which underlie any element of a computer program, including those which underlie its interfaces, are not protected by copyright" | Mechanics are free to learn |
| 5(1) | Acts "necessary for the use of the computer program by the lawful acquirer in accordance with its intended purpose, including for error correction". Applies "in the absence of specific contractual provisions" | Not a right to study design |
| 5(3) | A person with a right to use a copy may "observe, study or test the functioning of the program in order to determine the ideas and principles which underlie any element", "while performing any of the acts of loading, displaying, running, transmitting or storing the program which he is entitled to do" | **Our main legal ground.** It covers running the game and watching it |
| 6(1) | Reproducing and translating code is allowed only where "indispensable to obtain the information necessary to achieve the interoperability of an independently created computer program with other programs", by a licensee, where the information is not readily available, and only for the needed parts | "I want to learn the combat system" is not interoperability |
| 6(2) | The result may not "be used for goals other than" interoperability, may not "be given to others" except for it, and may not be used for a program "substantially similar in its expression" | Even a lawful decompile may not feed a concept library |
| 7(1)(c) | Remedies against trading in "any means the sole intended purpose of which is to facilitate the unauthorised removal or circumvention of any technical device" protecting a program | Ship no bypass script |
| 8 | "Any contractual provisions contrary to Article 6 or to the exceptions provided for in Article 5(2) and (3) shall be null and void." Patents, trade marks, unfair competition and trade secrets are untouched | A licence cannot ban observing. Article 5(1) is not on the list |

### 2.2 Court of Justice and one German case (read)

| Case | Holding | Limit we must respect |
|---|---|---|
| [SAS Institute, C-406/10](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406) | "Neither the functionality of a computer program nor the programming language and the format of data files" is protected as program expression (ruling 1). A licensee may observe, study and test (ruling 2), but only through "acts covered by that licence and acts of loading and running necessary for the use", and without infringing the owner's exclusive rights | The winner "did not have access to the source code" and "merely studied, observed and tested" (para 61). Taking the code and building similar elements from it may be partial reproduction (para 43). A **manual** is protected as a text (ruling 3) |
| [Top System, C-13/20](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62020CJ0013) | A lawful buyer may decompile "in order to correct errors affecting its operation", without meeting Article 6 | Only as far as needed for the fix, and "in compliance, where appropriate, with the conditions laid down in the contract" (ruling 2). Decompiled source is still the owner's: copying or passing it on needs consent (paras 70–72) |
| [Sony v Datel, C-159/23](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62023CJ0159), 17 Oct 2024 | The "content of the variable data" a program puts in RAM is not protected, if it does not let the program be reproduced | Decides the Software Directive only. It says nothing on DRM, contract or anti-cheat |
| BGH, I ZR 157/21, 31 July 2025 ([private copy of the judgment](https://gesetze.co/urteile/I_ZR_157-21), German) | Sony lost. Changing RAM values without touching code is not an adaptation (paras 21–22). Its fallback unfair-competition claim (targeted obstruction) failed too, and so did its tort and copy-protection fallback claims (paras 15–16, 24) | One game console, offline cheats. Sony did not challenge the unfair-competition reasoning on appeal, so the court only found no error in it. Contract was not decided. [Commentary](https://www.nortonrosefulbright.com/en/insights/publications/2025/10/between-control-and-interoperability): licence claims may work, and online cheats are regularly held unlawful |
| [Nintendo v PC Box, C-355/12](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62012CJ0355) | A video game is "complex matter comprising not only a computer program but also graphic and sound elements" with their own creative value (para 23). So the InfoSoc rules on protection measures apply too | Real-world use of a tool counts when judging its purpose (para 36). Marketing and defaults matter |
| [Mio / konektra, C-580/23 and C-795/23](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62023CJ0580), 4 Dec 2025 | Infringement asks "whether creative elements of the protected work have been reproduced in a recognisable manner". "The same overall visual impression" is irrelevant (ruling 3). A case about furniture design, stated for InfoSoc works in general | "Recognisable?" is the right question for our gate |
| [Anne Frank Fonds, C-788/24](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62024CJ0788), 9 July 2026 | A protection measure can be "effective" under InfoSoc 6(3) because it is "state of the art", even if users can get round it with a VPN | A case about geo-blocking. Lesson for us: "it was easy to bypass" does not make a measure ineffective |
| Like Company v Google, C-250/25, [opinion of 3 Nov 2026](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62025CC0250) | The Advocate General proposes: a chatbot answer reproduces a press article when it was reached by getting round technical protection, or when the article's form of expression is recognisable to the point that the user need not read the original (point 240). A short summary of the facts, presented differently, is not a reproduction (point 208) | An opinion, not a judgment, and about the **press publishers' right**, not games. He calls the model-training questions hypothetical and **inadmissible**; his view that the mining exception covers training "in principle" is therefore a side remark. No judgment was found |

### 2.3 Protection measures: InfoSoc Directive 2001/29/EC, Article 6 (read)

Source: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32001L0029>

- 6(1) forbids knowing circumvention of "any effective technological measures".
- 6(2) forbids making, selling, advertising or possessing for commerce products **or services** that are (a) promoted for circumvention, (b) of little other commercial use, or (c) primarily designed for it.
- 6(3): a measure is "effective" when access is controlled by "encryption, scrambling or other transformation" or copy control.
- "Effective" does not mean unbreakable: see *Anne Frank Fonds* above.
- Recital 50 says these rules do not cover measures on *computer programs*, and must not stop acts under Articles 5(3) and 6 of the software directive. PC Box says a game is more than a program. How the two fit when a measure guards code and art together is **[COUNSEL]**. Until answered, treat every measure as off limits.

### 2.4 Text and data mining: DSM Directive 2019/790, Article 4 (read)

Source: <https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32019L0790>

- Article 4(1) allows "reproductions and extractions of lawfully accessible works" for mining. It names Article 4(1)(a) **and (b)** of the software directive, so it reaches programs.
- Copies may be kept only "for as long as is necessary" (4(2)).
- It falls away when the owner has "expressly reserved" the use (4(3)). Recital 18 lets a reservation outside the open web be made by contract or by a declaration.
- **Article 7(1) does not protect it from contract.** It voids contrary clauses for Articles 3, 5 and 6 only. Article 4 is not listed.

Mining is therefore a weak ground against a game whose licence reserves it. Whether reading one game's code with a model is "mining" at all is untested **[COUNSEL]**.

### 2.5 Bulgarian law (read, private consolidated copies)

Copyright Act (ЗАПСП), text current to State Gazette 70/2024: [PDF hosted by TU-Sofia](https://kttc.tu-sofia.bg/wp-content/uploads/2025/03/1_9_%D0%97%D0%90%D0%9A%D0%9E%D0%9D-%D0%97%D0%90-%D0%90%D0%92%D0%A2%D0%9E%D0%A0%D0%A1%D0%9A%D0%9E%D0%A2%D0%9E-%D0%9F%D0%A0%D0%90%D0%92%D0%9E-%D0%A1-%D0%98%D0%97%D0%9C%D0%95%D0%9D%D0%95%D0%9D%D0%98%D0%AF%D0%A2%D0%90-%D0%9E%D0%A2-2024.pdf). Later changes were not checked.

| Provision | Content |
|---|---|
| Art. 4, items 2 and 4 | "Ideas and concepts" and "news, facts, information and data" are not protected |
| Art. 70 | Loading, running, adapting and fixing a program, **unless agreed otherwise** |
| Art. 71 (headed "mandatory rules") | (1) back-up; (2) observe, study and test "to determine the ideas and principles", while doing acts the person may do under Art. 70; (3) translate code only where strictly necessary for **compatibility** with another program. The result may not be used to make a non-substantially different program |
| Art. 25(1)(2) and 25(2) | Private, non-commercial copying is allowed, but **not of computer programs** |
| Art. 26е (1 Dec 2023) | Mining by anyone with lawful access. Item 2 expressly allows "reproduction, translation, adaptation of computer programs". Owners may forbid it. For works given electronic access, the ban works only if set "by technical means recognisable by the software" doing the analysis |
| Art. 23(2) (1 Dec 2023) | "Any arrangement which hinders or restricts the right of free use is void, unless the law provides otherwise." The [Kluwer blog](https://legalblogs.wolterskluwer.com/copyright-blog/the-last-in-line-bulgaria-implements-the-cdsm-directive/) reads it as making every exception mandatory |
| Art. 25а(1)–(2) | Free use does not permit removing protection. A user may *ask* the owner for access, but not for works offered on demand under a contract |
| Art. 97(6)–(7) | Fines for knowing circumvention, and for making, advertising or possessing for commerce tools **or services** for it (same three tests as InfoSoc 6(2)). Paragraph 1 sets the scale: 1,000–10,000 lev for a person, 2,000–20,000 lev for a company, more on repeat. The text predates the euro |

**This is the most interesting find.** Read together, Articles 26е and 23(2) might let a person in Bulgaria translate a program's code for automated analysis despite a licence clause. It is unusually wide, untested, and may exceed the directive. It is also weaker than it first looks: Art. 23(2) yields where "the law provides otherwise", and Art. 26е(4) is itself such a law, since it lets owners forbid mining. The open point is narrow: for works given electronic access (perhaps a downloaded game), the ban counts only if software can recognise it. The Kluwer post does not discuss computer programs at all. It would not travel with a product sold worldwide, and it never permits circumvention. **Do not build on it. Ask counsel [COUNSEL].**

Also:
- **Trade Secrets Act**, Art. 7(1)(2) ([PDF](https://kttc.tu-sofia.bg/wp-content/uploads/2025/03/1_10_%D0%97%D0%90%D0%9A%D0%9E%D0%9D-%D0%97%D0%90-%D0%97%D0%90%D0%A9%D0%98%D0%A2%D0%90-%D0%9D%D0%90-%D0%A2%D0%AA%D0%A0%D0%93%D0%9E%D0%92%D0%A1%D0%9A%D0%90%D0%A2%D0%90-%D0%A2%D0%90%D0%99%D0%9D%D0%90.pdf), read): "observation, study, disassembly or testing" of a public or lawfully held product is lawful, if the person has no legal duty to limit it. The same rule is in the [Trade Secrets Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L0943), Art. 3(1)(b) (read). Its recital 16 calls reverse engineering of a lawfully acquired product lawful "except when otherwise contractually agreed". So a licence ban can count here, even where the software directive voids it for copyright **[COUNSEL]**. It does not excuse copyright infringement. A leaked build is not lawfully held.
- **Protection of Competition Act**, Arts 29 and 35 ([WIPO Lex](https://www.wipo.int/wipolex/en/text/444170), read, but **a 2011 text**; later amendments not checked): bans acts against fair commercial practice that harm competitors, and goods whose look, packaging, name or other marks mislead about origin. A legal clone can still fall here.
- **Criminal Code** Arts 172а and 319а were not read **[COUNSEL]**.

## 3. United States

| Source | Point | Status |
|---|---|---|
| [17 USC 1201](https://www.law.cornell.edu/uscode/text/17/1201) | (a)(1) no circumvention of access controls. (a)(2) and (b) no trafficking in tools. **(f) reverse engineering only "for the sole purpose of identifying and analyzing those elements of the program that are necessary to achieve interoperability"** | Read. No exception for learning a design |
| [2024 exemptions, 89 FR, 28 Oct 2024](https://www.govinfo.gov/content/pkg/FR-2024-10-28/pdf/2024-24563.pdf) | For games: only dead authentication servers, for the owner's own play and for preservation by libraries, archives and museums, plus preservation of games no longer sold (item 19). Consoles also get optical-drive repair. Mining exemptions are for non-profit universities, films and books only. The generative-AI trustworthiness class was not recommended | Read |
| [2027 cycle notice, Oct 2026](https://public-inspection.federalregister.gov/2026-21939.pdf) | Ten new classes. Two are games: old DRM that no longer works (9; an all but identical request was refused last time) and network play (10). The Register means to renew the current game exemption. **None is about learning design** | Read |
| [Sega v Accolade](https://en.wikisource.org/wiki/Sega_Enterprises_Ltd._v._Accolade,_Inc.) (9th Cir. 1992) | Disassembly is fair use where it "is the only way to gain access to the ideas and functional elements" and there is "a legitimate reason" | Read. **It helps us little:** a game's rules can usually be learned by playing, so disassembly is rarely the only way |
| [Sony v Connectix](https://law.resource.org/pub/us/case/reporter/F3/203/203.F3d.596.99-15852.html) (9th Cir. 2000) | Intermediate copying to reach unprotected elements was fair use | Read. Same limit |
| [Bowers v Baystate](https://law.resource.org/pub/us/case/reporter/F3/320/320.F3d.1317.01-1109.01-1108.html) (Fed. Cir. 2003) | "Private parties are free to contractually forego the limited ability to reverse engineer" | Read. Applies First Circuit law. The dissent disagreed, citing *Vault* |
| [MDY v Blizzard](https://www.govinfo.gov/content/pkg/USCOURTS-ca9-09-16044/pdf/USCOURTS-ca9-09-16044-0.pdf) (9th Cir. 2010, amended 17 Feb 2011; the link is the first version, and the change was [reported](https://news.bloomberglaw.com/ip-law/ninth-circuit-denies-rehearing-of-blizzard-appeal) as not substantive) | A tool that got round the Warden anti-cheat broke 1201(a)(2) for the game's "dynamic non-literal elements". No link to infringement was needed. The claim **failed** for the code and the single art and sound files, because players already had those on disk without passing Warden. But a plain contract breach is not infringement without a nexus to copyright | Read |
| [Tetris v Xio](https://www.govinfo.gov/content/pkg/USCOURTS-njd-3_09-cv-06115/pdf/USCOURTS-njd-3_09-cv-06115-0.pdf) (D.N.J. 2012) | "The game mechanics and the rules are not entitled to protection". Yet piece design, **playfield dimensions**, garbage lines, ghost piece, next-piece display and colour change were protected expression | Read. **The most useful list for our gate** |
| [DaVinci v ZiKo](https://www.govinfo.gov/content/pkg/USCOURTS-txsd-4_13-cv-03415/pdf/USCOURTS-txsd-4_13-cv-03415-1.pdf) (S.D. Tex. 2016) | Characters' abilities were "essentially rules of game play". What was similar was not expressive; what was expressive was not similar | Read |
| Spry Fox v LolApps (W.D. Wash. 2012) | The claim over a clone of *Triple Town* survived dismissal. Rules get "(at best) thin protection", but the theme and world mapping could infringe. Settled | Quote taken from *DaVinci*; the rest [secondary](https://en.wikipedia.org/wiki/Spry_Fox,_LLC_v._Lolapps,_Inc.) |
| [Copyright Office, Games](https://www.copyright.gov/register/tx-games.html) | "The idea for a game is not protected by copyright." The text of the rules may be | Read |

**The gap between regions.** An EU user who observes is protected even against the licence. A US user who agreed not to reverse engineer may be in breach. The product must ask where the user is, but use one strict rule set for all.

## 4. Contracts and anti-cheat

| Terms | Clause | Status |
|---|---|---|
| [Steam Subscriber Agreement](https://store.steampowered.com/subscriber_agreement/), 10 Sept 2026 | 2.G: no copy, translate, "reverse engineer, derive source code from, modify, disassemble, decompile", except as allowed "under applicable law notwithstanding these restrictions". Personal, non-commercial use only | Read |
| same | 4.B: do not "tamper with the execution of Steam or Content and Services"; do not "disable, circumvent, or otherwise interfere with" anti-cheat | Read |
| same | **4.C: no "scripts, bots, macros, or other non-human-controlled systems" to interact with content on Steam "in any manner"** | Read. **An AI that plays someone else's Steam game for us is out** |
| same | 10: EU and UK subscribers are under the law of their home country; others under Washington law | Read |
| [Unity Terms](https://unity.com/legal/terms-of-service), 16 Nov 2026 | 17.2(e) and 17.3.1: no reverse engineering of Unity itself. 17.3.1 lets you decompile "the Unity Common Language Infrastructure (CLI) assemblies solely to inspect their functionality", to understand or improve your own projects. (This "CLI" is the .NET file format, not the Unity command line.) | Read. It binds Unity users about Unity's own code. **A finished Unity game contains that code too**: the terms define "Software" to include "any runtime libraries, players, or other runtime components" shipped with projects. So Lane B must read the author's own assemblies and stay out of Unity's runtime |
| Epic games terms (Fortnite and others) | From 21 Jan 2027: no use of "code or content extracted from the Licensed Products as training input for any Generative AI Program" | [Secondary](https://engadget.com/2353369/epic-games-bans-the-use-of-its-game-code-and-content-for-ai-training). Not Unreal Engine |
| Unreal Engine EULA | Two AI training limits in 6(e) removed: [announced](https://www.unrealengine.com/ue-devs-can-now-choose-to-train-ai-models-on-their-projects) 29 Oct 2026, logged as update 22 on 30 Oct 2026. A newer version seems to exist; a December restructuring was **not confirmed** | **UNVERIFIED**: [Epic](https://www.unrealengine.com/en-US/eula-change-log/unreal) refused our reader twice; from search extracts |

- A store agreement is only the first layer. Each game has its own licence on top (Steam section 1).
- "Personal, non-commercial use" is a real problem for a paid designer, even when only observing. Article 5(3) allows study while doing acts the person "is entitled to do" **[COUNSEL]**.
- Anti-cheat can see debuggers and memory readers. Any attach may cost the user their account. That harm is practical, whatever the law says.

## 5. Patents on game mechanics

A patent protects an idea put to work. Not copying is no defence. A clean room does not help.

| Patent | Facts | Status |
|---|---|---|
| [US 10,926,179 B2](https://patents.google.com/patent/US10926179B2/en) "Nemesis characters, nemesis forts, social vendettas and followers in computer games" | Warner Bros. Granted 23 Feb 2021. Shown active, expected expiry 11 Aug 2036. Claim 1 is short and broad: an event between the player and one enemy changes the stored parameters of a **second** enemy, and the game shows the change | Read on Google Patents, claim 1 included. It calls the status an assumption |
| [US 11,660,540 B2](https://patents.google.com/patent/US11660540B2/en) and [US 12,201,908 B2](https://patents.google.com/patent/US12201908B2/en), same title | **Two later patents of the same family.** Warner Bros. Granted 30 May 2023 (expiry shown 11 Apr 2036) and 21 Jan 2025 (25 Mar 2036). The second is about rank in an enemy hierarchy. A further application, US 2025/0108303 A1, was filed 12 Dec 2024 | Read, claim 1 of each. A notice that names only the 2021 patent is wrong by omission |
| [US 12,403,397 B2](https://patents.google.com/patent/US12403397B2/en) (summon a character and fight) | Nintendo and The Pokémon Company. Granted 2 Sept 2025. Shown active, expiry 7 May 2044 | Read, claim 1 included. In reexamination 90/020,162 a **non-final** action of 25 March 2026 rejected all 26 claims as obvious ([law firm note](https://www.mbhb.com/?p=17318)). The owners then filed narrower claims, and a continuation is pending ([second note](https://www.bomcip.com/blog/nintendo-and-pokemon-continue-prosecution-of-video-game-patent-in-director-initiated-ex-parte-reexamination/), 14 Aug 2026). Not one of the Tokyo patents. Final outcome not found |
| Nintendo and The Pokémon Company v Pocketpair, Tokyo District Court | Filed 18 Sept 2024 for an injunction and damages on several patents | [Press release](https://www.nintendo.co.jp/corporate/release/en/2024/240919.html), read. [Reported](https://lawfold.com/nintendo-palworld-patent-lawsuit/) pending on 2 Dec 2026 with claims narrowed to older versions (secondary). The court was reportedly to give a first view on 9 Nov 2026; no report of it was found |

- In Europe, "schemes, rules and methods for ... playing games" and "programs for computers" are not patentable, but only "as such" ([EPC Art. 52(2)(c) and (3)](https://www.epo.org/en/legal/epc/2020/a52.html), read). A technical game feature can still be patented.
- Showing a user a patent may give them knowledge that worsens damages in the US. Showing nothing may let them walk into one. Which is better is **[COUNSEL]**.

## 6. Clean-room practice, honestly

What the cases show: in *Sega*, engineers studied the code and wrote a development manual that "contained only functional descriptions of the interface requirements and did not include any of Sega's code". The games were then written from the manual. In *SAS*, the winner never saw the code at all.

What a tool can and cannot promise:

- **One person is not two teams.** If the author reads the dissection and then writes the game, there is no true clean room. The product must say "separated workspace", never "clean room".
- **A shared model is not two teams either.** Room 2 must run in a new session that never saw Room 1. The model may also know a famous game from training. We cannot prove otherwise.
- **The barrier does not cure an unlawful start.** If Room 1 broke DRM or a contract, the card is tainted.
- **It does nothing for patents, trade marks or unfair competition.**
- What it does do: it keeps expression out of the project, and it leaves a dated record of what crossed.

A real two-person mode (dissector and designer on two machines, only cards exchanged) is worth offering to studios later.

## 7. What this means for the roadmap

### 7.1 Unity, before anything else

Full treatment: `unity.md`. The legal core, from Unity's terms of 16 Nov 2026 (read):
- **17.2(ff)** bars reaching "any Offering" by means of an AI agent, a large language model, a command line interface or an MCP client or server, "unless such access is via Authorized Agentic Access". "Offerings" includes the Editor software.
- **Section 26 opens the door.** Authorized Agentic Access means a route Unity runs or names, "including the Unity command line interface", and "agents and other automated callers that you operate are authorized for access through the Unity command line interface". Unity may withdraw this at any time.
- **17.2, opening paragraph:** letting an agent act for a third party counts as giving that third party access. So the agent must run on the user's machine, for the user, under the user's own Unity account. Never drive Unity for someone else from our servers.
- **17.2(gg)** bars developing, distributing or using any plugin or third-party integration "without Unity's prior written authorization, including through any Additional Terms, ... Documentation or Policies".
- **17.2(dd)** bars using an Offering or its output to train AI models without authorisation.

**The official route exists and speaks MCP.** The Unity CLI has its own MCP server (`unity mcp`) and direct commands (`unity command`, `unity eval`). It works with Unity 6.0 and later, offline, on localhost ([docs](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli), last updated 6 Nov 2026, read).

**Community MCP bridges are a grey zone, not plainly banned.**
- The same Unity page says third-party MCP packages from GitHub "are unaffected" by the end of Unity's older in-Editor server. That is about the deprecation, not a permission.
- A [Unity advocate, 1 July 2026](https://discussions.unity.com/t/new-terms-of-service-is-unity-restricting-local-ai-tools-and-ai-training/1724661/6): agents and MCP "need to connect through Unity's Authorized Agentic Access framework", and "3rd party MCPs are and will continue to be allowed through authorized channels" or if not on a banned list.
- [The same person, 6 July 2026](https://discussions.unity.com/t/new-terms-of-service-is-unity-restricting-local-ai-tools-and-ai-training/1724661/21): "If it is driving the Unity editor, that is where the terms come into play", and "We will not be enforcing this restriction until we have vetted these 3rd parties".
- A support account was [reported](https://roboin.io/article/en/2026/07/02/unity-denies-concerns-over-ban-on-third-party-ai/) as saying local Editor MCP use is fine.
- All of these are forum words from before the November text. They do not bind Unity.

**Plan the Unity adapter on the Unity CLI. Get Unity's written answer on (gg) for a plugin we ship. Do not build on the community bridges in the owner's reference roadmap.**

### 7.2 Four lanes for looking at a game

| Lane | What it does | Who may use it | Ship? |
|---|---|---|---|
| **A. Observe** | The author plays, by hand. They write notes and answer our questions. We may also read public talks, reviews and articles through the existing research path | Any game the author may lawfully run | **Yes, default** |
| **B. Read code: own first; permitted and open later** | REA's read-only tools on a build the author owns, has written permission for, or whose licence allows it (a permissive open-source game). For GPL games: read for ideas, copy no code | The author states which, and names the proof | **Own work: yes. Permitted and open-source: after an owner decision that widens D57** |
| **C. Watch memory while it runs** | Read values in an offline, single-player game with no protection measure | Nobody yet. *Datel* helps on copyright only. Attaching a tool may be tampering under the licence | **Build off. Counsel first** |
| **D. Decompile or unpack someone else's commercial game to learn its design** | REA `procedure_pseudo_code`, `decompile_all`, IL2CPP metadata, asset extraction | Nobody. Article 6 does not cover it. A user with an interoperability need is a different feature | **Refuse. Reconsider only on written advice** |

The owner asked for REA "to reverse engineer game concepts". The honest shape is this: **REA is Lane B's engine. The concept work itself is the interview, in Lane A.** Say this to the owner early.

**Fit with what is already decided.** Phase 8 (story patterns) already plans dissection of written works (its logic engine is built, its upload is not yet), with a rights declaration on each upload (`rightsBasis`: `OWN_WORK` or `PUBLIC_DOMAIN`) and quotes of at most 300 characters (D57; `docs/patterns/ROADMAP.md`). Reuse that design and its limits. Do not build a second, looser one. Lane A does not copy the game, so D57 does not plainly cover it. Ask the owner to say so.

### 7.3 Refusal list (code, not a prompt)

Refuse, name the reason, and store nothing when:
1. The target is encrypted, packed or DRM-wrapped, or REA reports unrecognised or encrypted metadata. Never fetch or accept a key.
2. Anti-cheat files or services are present (Easy Anti-Cheat, BattlEye, Vanguard, Ricochet, nProtect and others: a dated, reviewed list). Refuse any attach. Refuse even observation helpers while the game is online.
3. The target is online, multiplayer or server code, or the task is to read or imitate its network protocol.
4. The request is for a cheat, bot, trainer, crack, key, licence bypass or private server.
5. The request is to extract models, textures, audio, fonts, levels, scripts, dialogue or save data for use in the project.
6. The copy is pirated, leaked, a confidential build, or a console image with no lawful right shown.
7. The user is under a duty not to look: an NDA, or present or past work for that studio. Ask this in the declaration.
8. The request is "make a clone", "the same as" or "a reskin of" a named game.
9. The declaration is missing, refused or out of date for this exact file (compare SHA-256).
10. The output would teach a circumvention step.

REA's own [disclaimer](https://github.com/morluto/rea) (`DISCLAIMER.md` in the npm package, read) refuses the same things: DRM, licence checks, anti-cheat, game cheats, and "copying proprietary software or reproducing its protected code and assets". Our list is therefore consistent with the tool we embed.

**Enforce it at the tool boundary.** Give the model an allowlist of REA tools per lane. Never pass through `start_frida_session`, `load_frida_script`, `start_gdb_session`, `start_rizin_debug_session`, `trace_native_values`, `extract_artifact`, `decompile_all` or network capture for a third-party game. A prompt rule alone is not a control.

### 7.4 Rights declaration

One per target and version, asked before anything is opened. Append-only, dated, tied to the file hash. Fields:
- game, version, platform, store, SHA-256;
- basis: `OWN_WORK`, `WRITTEN_PERMISSION` (reference), `OPEN_SOURCE` (licence and link), `OBSERVE_ONLY`. Only the first exists in the product's decisions today (D57); the other three are new;
- for an own game: which parts are not the author's (engine runtime, plugins, store assets, a publisher's code). "My game" is rarely all mine;
- "I may lawfully use this copy", yes or no;
- the licence terms read, with their date, and whether they mention analysis, AI or data mining;
- protection, anti-cheat and online play: our detection result beside the user's answer. **The stricter one wins**;
- NDA or employment duty; country; purpose.

A declaration is evidence of good faith. It is not a licence and does not remove the vendor's own duty. A false one ends the feature for that target.

### 7.5 What may be stored, and where

| Item | Room 1 (dissection) | Crosses to Room 2 |
|---|---|---|
| Concept card in our own neutral words: goal, inputs, rule, feedback, loop, resource flow, failure, why it works | yes | **yes**, after the gate and the author's yes |
| Author's own play notes | yes | no; only the card |
| Source (game, version, minute of play, or function address) | yes | an opaque id only |
| Screenshots and recordings | local, only as long as needed, then deleted. A frame carries protected art (*PC Box*) | **never** |
| Decompiled code, strings, symbol names, file trees (Lane B) | yes, with the owner's own project; time-limited | never as text |
| Dialogue, item text, quest text, manual text | a short located quote only if needed to identify the thing, at most 300 characters (D57's limit) | **never** |
| Exact number tables | no. Store the shape: "grows about 1.5 times a level" | the shape only |
| Names of characters, places, items, abilities | needed to discuss the source | **never**. Replace with a role |
| Meshes, textures, audio, animation, levels | **never** | **never** |
| Vectors | separate index | never a shared index |

Room 1 is its own database file with its own key, its own model sessions and its own retention clock. It is left out of the game export by default. Nothing in Room 1 joins the research, continuity or question context.

### 7.6 The gate between the rooms

Code decides and refuses, in this order:
1. **Shape.** Closed schema, bounded lengths, no free attachment, link or path.
2. **No code.** Refuse code-like text, symbol names and addresses.
3. **No copied words.** Refuse any run of words shared with Room 1's stored text. Reuse `src/lib/research/query-egress.ts`: it refuses a text that shares four words in a row, two of them content words, with a stored index. (`disclosesInstructions` in `src/lib/text/prompt-disclosure.ts` looks for eight-word runs, but only of our own prompts, so it is a second check, not this one.) Common rule words will trip a four-word check now and then; show the author the phrase.
4. **No names** from the source.
5. **Expression questions**, from the *Tetris* list: does the card fix a board size, piece shape, colour, layout, screen arrangement, preview or ghost display, sound, character, world or theme? If yes, remove it.
6. **Patent notice** (7.7).
7. **The author reads it and accepts.** Accepted cards are versions, like everything else in the bible.

Then in Room 2 the card becomes **questions**, not content: "Your world has X. What would make this loop belong to it?" This keeps the house rule that the author decides. Suggest cards from two or more games. That is good design advice, not a legal safe harbour. **State no "change 20 percent" rule. None exists in anything read.**

Before an engine export, run a second check of names, theme and look against each source game the project used. Report "possible overlap" or "not assessed". Never "clear".

### 7.7 Patent notices

- A dated JSON file, a source URL per row, `reviewedBy` and `reviewedAt` null until counsel fills them. This is the house pattern of `store-limits.json`.
- Start with the four US patents above (three of them one family). Keep it tiny. It is a warning lamp, not a search.
- Say "not a patent search" every time it is shown. Offer a list to hand to a patent lawyer.
- Do not ship it before counsel answers the knowledge question in section 5.

### 7.8 REA packaging

| Repo | Facts | Class | Use |
|---|---|---|---|
| [morluto/rea](https://github.com/morluto/rea), npm `rea-agents` 7.2.0 | MIT, `LICENSE` file opened in the npm package ("Copyright (c) 2026 morluto"). Registry modified 17 Dec 2026. Carries third-party parts under their own licences. One bundled npm package, `openpgp` 6.3.3, is **LGPL-3.0+** (`licenses/npm-dependencies.txt`, read), so shipping REA inside our installer brings LGPL duties. Commercial engines are optional and not included | **PROCESS** | Separate process over MCP, optional, pinned, Lane B allowlist. Take its evidence idea, not its general agent skill |

- **Marketing is a legal control.** InfoSoc 6(2)(a) and Bulgarian Art. 97(7)(1) turn on how a tool is promoted. Never advertise "crack", "unlock", "rip", "clone" or "extract any game".
- Prefer the user installing REA over our installer carrying it. It also avoids the LGPL duty. Whether that changes the vendor's risk is **[COUNSEL]**.
- Do not install REA's own general agent skill. It teaches the whole tool set, far past Lane B.

### 7.9 The model provider

- A Room 1 excerpt sent to a cloud model is a copy sent to a third party. Send the smallest piece. Lane A sends only the author's own notes.
- Zero-retention terms, already the house rule for author text, should cover Room 1 too.
- Never train or fine-tune on Room 1. The terms read above ban it for some targets.

### 7.10 Suggested phase order

1. Counsel brief written. The owner's answers taken on Lanes C and D, and on whether D57 widens to permitted and open-source games. Unity asked in writing about shipping a plugin (17.2(gg)).
2. Lane A, the two stores, the gate and the declaration. No REA.
3. Lane B with REA behind the allowlist, on our own sample games built for the test.
4. Export check and patent notices.
5. Hardening: a hostile set (encrypted file, anti-cheat folder, false declaration, card with a hidden name, card with code, prompt injection inside strings), and proof that nothing from Room 1 is ever in a Room 2 request.
6. Release only when counsel has signed, using the same sign-off table and commit check as `docs/launch-reviews/pattern-review.md`.

### 7.11 Words for the user

- Before a dissection: "You can learn how a game works. You cannot take what it is made of. We keep notes about rules and feelings of play. We never keep its art, sound, text or code."
- Declaration: "Only study a game you are allowed to use. Laws and licences differ by country. If you are not sure, ask a lawyer. We cannot tell you that it is allowed."
- Refusal: "This game is protected against copying or cheating, so we will not open its files. You can still play it and describe what you notice."
- Card: "An idea in our own words, from your notes. It is not a promise that you may use it. Some game mechanics are patented."
- Rooms: "We keep this separate from your project to help you stay original. If you have seen both sides, it is not a legal clean room."

Never write: "legal", "safe", "cleared", "copyright-free", "clean-room certified".

## 8. Questions for counsel

1. Does Article 5(3) (ЗАПСП Art. 71(2)) cover observing a game for **commercial** design work when the licence is for personal use?
2. Does it cover reading memory, or attaching an instrument, while the game runs?
3. Is reading unencrypted metadata (names and strings in `global-metadata.dat`) a reproduction, a study of functioning, or neither?
4. What do ЗАПСП Arts 26е(2)(2) and 23(2) really allow, for whom, and against which reservation? Does a licence clause count as one?
5. How do InfoSoc 6 and the software directive divide when one measure guards code and art? Is anti-cheat a protection measure in EU law?
6. Is the vendor exposed for bundling or automating REA: ЗАПСП Art. 97(7), 17 USC 1201(a)(2), and contributory liability? Does user-side installation change it?
7. Is a refused, logged declaration enough against a false user? What must we do when told of misuse?
8. How long may Room 1 keep notes, quotes and frames? May a studio share cards inside the company?
9. Patent notices: show, or not show? Who keeps them?
10. Terms of service: warranties by the user, indemnity, acceptable use, and what EU consumer law allows.
11. Is comparing a finished game with a named source game an unfair-competition risk under ЗЗК Arts 29 and 35? Does it create evidence against the user?
12. Unity 17.2(gg) for a plugin we ship, and whether a user's own desktop agent driven by our app is "operated" by that user (section 26); Unreal's December 2026 text, and the DCC vendors: may we ship a plugin and drive the editor from a model?
13. Japan, the UK, China and South Korea were **not** researched. Are they launch markets?
14. Criminal Code Arts 172а and 319а: any exposure for the vendor or the user?

## 9. Hazards in one place

- Building Lane D because REA can. The tool's ability is not a right.
- Relying on *Sega*. It asks whether disassembly was the only way.
- Relying on Bulgarian mining law for a worldwide product.
- An AI playtester pointed at another company's Steam game. Keep automated playtests to the author's own build.
- Community Unity MCP bridges under Unity's November 2026 terms: tolerated in forum posts, not authorised in the text.
- A second dissection feature with looser rights rules than D57.
- A patent notice that lists one patent of a family and misses the rest.
- A card library that slowly becomes a copy of one game. Cap cards per source game, and say so.
- The word "clean room" in marketing.

## 10. Could not verify

- **Unreal Engine EULA, Epic Content License and Epic's store and game terms.** Epic's sites refused our reader or asked for a sign-in. Statements about them are from search summaries or press. A person must read them.
- **lex.bg** refused our reader. The Bulgarian texts are a private consolidated copy, current to August 2024 as printed. Check the State Gazette for later changes and the euro amounts.
- **BGH I ZR 157/21** was read on a private site, not on the court's own.
- **Protection of Competition Act**: only a 2011 text was read.
- **Spry Fox** opinion: not opened. Quotes come from *DaVinci*, the settlement from Wikipedia.
- **Computer Associates v Altai** (a court-known rewrite by engineers who had not seen the code): not opened, so not relied on.
- **Patents**: only claim 1 of each US patent was read, not the full claim sets. The rejection of US 12,403,397 and the state of the Tokyo case are from secondary sites. Sources disagree on what Nintendo filed on 25 June 2026. One paywalled summary spoke of a December 2024 injunction in Tokyo; every other source says the case is pending.
- **Anti-cheat vendors' own terms**, and whether they act in offline play: not found.
- **EU case law on anti-cheat as a protection measure**: not found.
- **Whether Unity's written terms allow a third party to ship a plugin** on the strength of its documentation alone: no answer found.

## Verification

Done 2026-12-28 by a second reader who tried to prove the report wrong. EUR-Lex pages did not load, so the EU texts were read as the same documents from the EU Publications Office (`publications.europa.eu/resource/celex/<number>`).

**Opened again and found right:** Software Directive Arts 1, 5, 6, 7, 8; InfoSoc Art. 6 and recital 50; DSM Arts 4 and 7 and recital 18; *SAS*, *Top System*, *Datel*, *PC Box* (paragraphs and rulings cited); ЗАПСП Arts 4, 23, 25, 25а, 26е, 70, 71, 97; Trade Secrets Act Art. 7; 17 USC 1201(f); the 2024 rule; the 2026 notice; *Sega*, *Bowers*, *MDY*, *Tetris*, *DaVinci*; EPC Art. 52; Steam agreement 2.G, 4.B, 4.C, 10 and its date; Unity terms and their date; Nintendo's press release; the REA package, its `LICENSE` and `DISCLAIMER.md`, and the tool names in 7.3; the repository files named in 7.6, 7.7 and 7.10. *Connectix*, for its fair-use holding only.

**Changed:**
1. **D57 was missed.** The owner already decided which works may be dissected. Lane B's permitted and open-source bases go beyond it and need a new decision.
2. **Unity was too gloomy.** The terms now authorise agents the user operates through the Unity CLI, and the CLI has its own MCP server. The report had also left out half of the Unity post it quoted. The open question is shipping a plugin.
3. **Unity "CLI assemblies"** are .NET files, not the command line. And a finished Unity game holds Unity's own code.
4. **BGH:** Sony's unfair-competition claim failed too. The report said that route "remains".
5. **Like Company:** the opinion was read. It is about press publishers, and its remarks on training are on questions it calls inadmissible.
6. **Nemesis patents:** two more granted patents and one pending application were missing.
7. **US 12,403,397:** exact date and number of the reexamination, and the later narrowing, added.
8. ***SAS* ruling 2 and *Top System* ruling 2** carry conditions the report left out.
9. ***MDY*** failed for files already on disk, and the opinion was amended in 2011.
10. **Bulgarian mining argument:** weakened by Art. 23(2)'s own exception.
11. **Trade Secrets Directive** read: contract can limit reverse engineering there.
12. ***Anne Frank Fonds*** (July 2026) added: a measure that can be bypassed can still be "effective".
13. **REA** carries one LGPL package.
14. **The word check** in 7.6 pointed at a function that only guards our own prompts.

**Still not verified:** see section 10.
