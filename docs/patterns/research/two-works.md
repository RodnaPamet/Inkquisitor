> **A research record of 27 December 2026, not maintained.** Written for the story patterns phase ([`../ROADMAP.md`](../ROADMAP.md)) by one of four research agents. It records what was found and how sure each finding is; where it differs from the build specification or `docs/ROADMAP.md`, those win. In particular, D53 (decided after this record) cites the Odyssey by book and Butler paragraph only, with no Greek line number in v1; the Greek line references below were the research's own way of checking places, and none is stored in the product (Phase 8.0).

# Dissecting the Divine Comedy and the Odyssey: texts, structure, patterns and gold cases

Every line reference below was checked against the texts themselves. The Italian comes from GITenberg's Project Gutenberg #1012, the Greek from Perseus's TEI of Murray's 1919 edition, and the English from the GITenberg files named in section 2. Nothing in the repository was changed. The downloaded texts and the scripts used to locate lines were not kept.

## Summary

- **Recommended catalogue texts:**
  - Longfellow's *Divine Comedy* (1867), verse translated line for line.
  - Butler's *Odyssey* (1900; second edition 1922, edited by H. F. Jones), plain prose.
  - Both are public domain in the US and the EU, and both are fetchable from `raw.githubusercontent.com`.
- **Locations need two systems.** The Commedia can use the standard canto:line, which Longfellow keeps. The Odyssey needs book plus paragraph in Butler, with a hand-authored crosswalk to the standard book.line of the Greek, because Butler's prose has no line numbers.
- **Butler uses Latin names** (Ulysses, Minerva, Jove, Mercury). So do Dante and Longfellow (Ulysses, Virgilius). An alias table is therefore mandatory, and it also helps: the two works' literal bridges (Inferno 26, Purgatorio 19.22, Paradiso 27.82-83) resolve directly.
- **The strongest cross-story patterns** for recombination:
  - the thrice-failed embrace of a shade;
  - the judge of the dead;
  - the catalogue of the dead;
  - recognition by a sign;
  - a first-person narrator framed inside the story;
  - the song that holds the traveller back;
  - prophecy by the dead;
  - the descent with a ritual threshold;
  - hospitality violated.
- **Licence hygiene.** Strip every Project Gutenberg reference, as the prose corpus already does. Several of the old-format files have no `*** START OF` line, so `scripts/prose-corpus/build-corpus.mjs` cannot cut them unchanged. Use neutral names for the patterns: none of `FRAMEWORK_NAMES` ("Hero's Journey", "monomyth" and so on), and nothing copied from Propp or Thompson's motif index (both are still in copyright, so inspiration only).

## 1. Which translations are free in both the US and the EU

The US test: published in 1930 or earlier (as of 1 January 2026). The EU test: the author **and** the translator died more than 70 years ago, because a translation carries its own copyright.

| Work | Translator / edition | Published | Translator died | US | EU | Form | Notes |
|---|---|---|---|---|---|---|---|
| Commedia | **H. W. Longfellow** | 1867 | 1882 | PD | PD | blank verse, **line for line** | Line counts match the Italian canto for canto (checked: Inf. I 136, Par. XXXIII 145, 14,233 in all). Archaic word order; names sometimes Latinised ("Virgilius"). |
| Commedia | H. F. Cary | 1805–14 | 1844 | PD | PD | Miltonic blank verse | Line count not kept; longest (about 152,800 words with apparatus). |
| Commedia | C. E. Norton | 1891–92, rev. 1902 | 1908 | PD | PD | plain prose | Very readable, but no line numbers and footnotes interleaved. Good secondary text. |
| Commedia | Italian (PG #1000 / #1012) | — | — | PD | see note | terza rima | The source edition is **not stated** ("anonymous volunteer"). Note below. |
| Odyssey | **Samuel Butler** (2nd ed., H. F. Jones) | 1900 / 1922 | 1902 / 1928 | PD | PD | plain prose | Latin names; 187 footnote markers; about 2,900 words of prefaces (Butler's "authoress" theory) to strip. |
| Odyssey | Butcher & Lang | 1879 | 1910 / 1912 | PD | PD | archaising "Biblical" prose | Greek names. The GITenberg file says "version 08a: it needs more proofreading". |
| Odyssey | A. T. Murray (Loeb) | 1919 | 1940 | PD | PD | prose, Greek names | Perseus TEI carries Greek line milestones every five lines, but **the encoding is CC BY-SA 4.0**. |
| Odyssey | Chapman / Pope (with Broome and Fenton) / Cowper | 1614–16 / 1725–26 / 1791 | — | PD | PD | rhymed fourteeners / couplets / blank verse | Hard to quote and ground; Pope's text has three translators. |
| Odyssey | Greek (Murray 1919, Perseus) | 1919 | 1940 | PD text | PD text | hexameter | CC BY-SA encoding; 12,110 lines. PG #52693 is Didot's *Latin* version, not Greek. |

**The Italian.** Project Gutenberg posted it in 1997, so whatever edition it rests on was published by then. Petrocchi's 1966–67 critical text, which its spelling resembles (for example "ché" at Inf. 1.3), is long free. The EU Term Directive (2006/116/EC, art. 5) lets member states protect critical editions for up to 30 years; Italy gives 20 years and Germany 25. A 1997 base edition is therefore already out of protection in Italy and Germany. The residual risk is a base edition from that late period in a state using the full 30 years. I would identify the base edition before shipping it, and treat the Italian and Greek as an optional reference layer, not version-1 catalogue text.

**Recommendations.**

- **Commedia: Longfellow.** Line-for-line verse is the only public-domain English that keeps canonical canto:line citations. That matters three ways:
  - gold-case locations and provenance stay exact;
  - the text crosswalks to the Italian for free;
  - quotes cite the same numbers every commentary uses.

  The cost is archaic syntax, so grounding checks see inverted word order. Norton is the plain-prose fallback if the owner prefers prose.
- **Odyssey: Butler.** It is the plainest prose (best for grounding and quoting), the paragraphs are short (about 114 words on average) and it is clean. The cost is that it has no line numbers, and Butler's Latin naming needs the alias table. Murray is the alternative if the owner accepts CC BY-SA attribution and share-alike for the stored derivative (a rule 7 decision). Use Murray's line milestones only as a reference while authoring the crosswalk: line numbers are facts.

## 2. Where to fetch them (github.com and raw.githubusercontent.com only)

The per-repository GitHub REST API is refused in this session, but `search/repositories`, `raw.githubusercontent.com` and `git ls-remote` all work. Every repository is on branch `master`, with licence `NOASSERTION` and last pushed in 2018 (#1000 in 2021). Pin the commit hash and the file's SHA-256.

| Text | Repository | File | PG # | master commit | Body |
|---|---|---|---|---|---|
| Butler *Odyssey* | `GITenberg/The-Odyssey--13-Rendered-into-English-prose-for-the-use-of-those-who-cannot-read-the-original_1727` | `1727.txt` (sha256 `e8adbea2…b568`) | 1727 | `e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53` | 117,217 words of narrative in 24 books and 1,027 paragraphs; footnotes about 9,000 words |
| Longfellow, complete | `GITenberg/Divine-Comedy-Longfellow-s-Translation-Complete_1004` | `1004.txt` (sha256 `1027a101…31ad`) | 1004 | `b8c141a2936da33a2cce3e47fbd7827bc5297958` | about 14,233 lines, about 111,000 words (Inf. ≈37.3k, Purg. ≈37.3k, Par. ≈37.4k) |
| Longfellow, by cantica | `…Longfellow-s-Translation-Hell_1001`, `…-Purgatory_1002`, `…-Paradise_1003` | `1001.txt`, `1002.txt`, `1003.txt` | 1001–3 | — | #1001 has modern START/END markers; #1002 and #1003 are old-format |
| Italian | `GITenberg/La-Divina-Commedia-di-Dante-Complete_1000` (also `La-Divina-Commedia-di-Dante_1012`) | `1000-0.txt`, `1012-0.txt` | 1000 / 1012 | `8ae2f786…` (#1000) | UTF-8, 14,233 lines |
| Butcher & Lang | `GITenberg/The-Odyssey-of-Homer-Done-into-English-Prose_1728` | `1728.txt` | 1728 | `a988b02d…` | about 143,000 words, including apparatus |
| Norton | `GITenberg/The-Divine-Comedy-Volume-{1-Hell_1995,2-Purgatory_1996,3-Paradise_1997}` | `1995.txt` etc. | 1995–97 | — | about 153,000 words with notes |
| Greek / Murray | `PerseusDL/canonical-greekLit`, `data/tlg0012/tlg002/tlg0012.tlg002.perseus-grc2.xml` and `…-eng3.xml` | — | — | `7d430e75…` | CC BY-SA 4.0 |

**The trademark terms.** Licence §1.C says that for a work unprotected by US copyright, Project Gutenberg does not claim a right to prevent copying or derivative works "as long as all references to Project Gutenberg are removed". Otherwise §1.E.1–1.E.9 bind, and §1.E.8 asks for a 20% royalty on commercial use under the trademark. The old "Small Print!" (Ver.04.29.93) in #1004 and #1728 says the same: distribute freely "if you either delete this 'Small Print!' and all other references to Project Gutenberg". The precedent is `docs/prose-check-corpus.md` together with `build-corpus.mjs`, which throws if "gutenberg" survives in a kept paragraph.

**What a build script must handle:**

- **Old-format files** (#1004, #1002, #1003, #1728) have no `*** START OF … EBOOK` line. Cut after `*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*` and before `End of (The )?Project Gutenberg Etext`.
- **#1004 has Project Gutenberg mentions inside the body.** A volunteer's note sits after the Small Print ("For this Project Gutenberg edition…"), and a closing "milleditio" essay sits near its end. Longfellow's appended "Six Sonnets on Dante's Divine Comedy" (his own, public domain) also need dropping.
- **Verse must keep its lines.** `build-corpus.mjs` joins blank-line-separated blocks into paragraphs, which would merge each tercet and destroy line numbers. A canto is 115–160 lines, about 1,100 words or 1,500 tokens, so roughly one source chunk per canto. A quote that spans line ends needs whitespace and indent folding: Longfellow indents lines 2–3 of each tercet by two spaces.
- **Butler** books run from 3,364 words (VII) to 8,072 (IV), which is three to six chunks each. Strip `{n}` markers and the FOOTNOTES block, which contains `[Greek]` placeholders. Each book opens with an argument line in capitals; I count it as ¶0.

## 3. The structure of each work

**Commedia.** 3 cantiche of 33 canti each, plus the prologue canto Inf. 1, gives 100. It is in terza rima (ABA BCB …), hendecasyllables, so each tercet has 33 syllables. There are 4,711 tercets and each canto closes on one extra line. The cantiche run 4,720, 4,755 and 4,758 lines; cantos run from 115 lines (Inf. 6, 11) to 160 (Purg. 32). Each cantica ends on *stelle*: Inf. 34.139 "a riveder le stelle", Purg. 33.145 "salire a le stelle", Par. 33.145 "l'altre stelle".

The world is graded by nines. Hell has 9 circles (plus the vestibule), ordered incontinence, then violence, then fraud, lowest (Virgil's map, Inf. 11.22–27). Purgatory is Ante-Purgatory, 7 terraces and the Earthly Paradise. Paradise is 9 heavens plus the Empyrean. The story is a retrospective first-person narrative with two selves: Dante the poet and Dante the pilgrim.

**Contrapasso** is the rule that a punishment answers its sin. The word occurs once, at Inf. 28.142 ("Così s'osserva in me lo contrapasso"), which Longfellow renders "counterpoise". Detection must therefore work by role structure, never by keyword.

The guides change: Virgil (Inf. 1.61 to Purg. 30.49), Beatrice (Purg. 30 to Par. 31.64) and Bernard (Par. 31.58 onwards).

**Odyssey.** 24 books and 12,110 lines, from 331 (Book 6) to 847 (Book 4). It opens in medias res: the proem (1.1–10), then Odysseus held by Calypso.

- **Books 1–4:** the Telemachy, a deliberate delay; Odysseus appears only in Book 5.
- **Books 5–8:** Calypso and the Phaeacians.
- **Books 9–12:** Odysseus narrates his own wanderings (9.1–12.453), framed by Phaeacian hospitality. The frame is marked by a repeated formula: 11.333–334 = 13.1–2 (the hosts "held in silence, spellbound, throughout the shadowy halls").
- **Books 13–24:** the return to Ithaca, the disguise, the suitors' slaughter (22), recognitions, the second visit to the dead (24.1–204) and the settlement.

The recognition formula also repeats: 23.205–206 (Penelope) = 24.345–346 (Laertes), "her knees were loosened … as she recognised the sure signs (σήματα)".

The ring structures most cited:

- Agamemnon's failed homecoming as the counter-example (1.29–43, 11.405–434, 24.191–202);
- two visits to the dead (11, 24);
- the scar's backstory embedded inside the scar scene (19.393–466).

Lord's traditional sequence for a return song is absence, devastation, return, restoration of order.

**Direct bridges.** Dante read no Greek. His Ulysses comes through Latin, mainly Virgil, and the last voyage (Inf. 26.90–142) is Dante's invention. The two works still touch literally:

- Homer is in Limbo (Inf. 4.88).
- Circe, Penelope, Laertes and Telemachus are named at Inf. 26.91–96.
- The Siren boasts "Io volsi Ulisse del suo cammin vago" (Purg. 19.22).
- The shore no returning man ever saw (Purg. 1.130–132).
- "il varco folle d'Ulisse" (Par. 27.82–83).

## 4. The building-block patterns

Notation:

- Odyssey locations are Greek book.line, then Butler "Bk ¶n" (paragraph ordinal within the book, ¶0 being the argument line).
- Commedia locations are cantica canto.line; Longfellow's numbering is identical.

1. **Descent to (or consultation of) the dead.**
   - Roles: traveller, instructor, threshold, rite, shades, first speaker.
   - Order: instruction, then threshold, then rite, then the shades approach, then the privileged speaker first, then the others.
   - Odyssey: Circe instructs (10.490–540); the trench and blood (11.23–50, XI ¶2); Teiresias must drink first (11.49–50, 11.90).
   - Commedia: guide proposes (Inf. 1.112–123); doubt citing precursors ("Io non Enëa, io non Paulo sono", 2.32); gate (3.1–9); ferryman Charon (3.82–).
   - Second Odyssey instance: Hermes leading the suitors' souls (24.1–14, XXIV ¶1).
2. **Guide and its relay.**
   - Roles: guide, ward, sender, successor.
   - Relations: sent-by, hands-over-to.
   - Commedia: Beatrice sends Virgil (Inf. 2.52–72); Virgil's farewell (Purg. 27.127–142, "io te sovra te corono e mitrio"); Virgil gone (30.49–54); Bernard replaces Beatrice (Par. 31.58–69).
   - Odyssey: Athena as Mentes (1.105, I ¶14); Hermes and the moly (10.302–306, X ¶24); Circe hands Odysseus on to Teiresias (10.490–495); Athena sends him on to Eumaeus (13.404–406).
3. **Prophecy by the dead.**
   - Roles: dead seer or ancestor, traveller, foretold ordeal, foretold end.
   - Odyssey: Teiresias (11.100–137, XI ¶7–9; the oar, 11.121–137).
   - Commedia: Farinata (Inf. 10.79–81); Brunetto (15.61–78); Cacciaguida on the exile (Par. 17.55–60, "come sa di sale / lo pane altrui").
4. **Failed embrace of a shade** (cross-story, exact).
   - Roles: living traveller, beloved or known shade.
   - Order: recognition, then reaching out three times, then empty hands, then the shade's explanation or reaction.
   - Odyssey: Anticleia (11.204–208, XI ¶15).
   - Commedia: Casella (Purg. 2.76–84, "tre volte dietro a lei le mani avvinsi").
5. **Judge of the dead.**
   - Roles: judge, the dead, verdict.
   - Odyssey: Minos gives judgments to the dead who ask him (11.568–571, XI ¶48).
   - Commedia: Minos examines and *assigns a place*, coiling his tail once per circle (Inf. 5.4–15).
   - Bind "assigns place" only in Dante.
6. **Catalogue of the dead.**
   - Roles: viewer, presenter, named entries each with a fate.
   - Odyssey: the heroines (11.225–332, XI ¶18–27; Odysseus presents them himself) and the punished (11.568–600).
   - Commedia: the lustful named by Virgil (Inf. 5.52–69); the noble pagans (4.121–144).
7. **Punishment fitting the crime.**
   - Roles: sinner, crime, punishment, the correspondence.
   - Commedia: explicit at Inf. 28.139–142 (divided father from son, so carries his head divided) and Inf. 20.37–39 (wished to see too far ahead, so looks behind).
   - Odyssey: only a proto-form (11.576–600).
8. **Hospitality, honoured and violated.**
   - Roles: guest, host, divine guarantor, offence, retribution.
   - Order: arrival, reception, feast and bath, identification, gifts, conveyance. A violation inverts or skips a step.
   - Honoured: Phaeacians (6–8, 13); Eumaeus (14).
   - Violated: Polyphemus (9.266–280, IX ¶16–17: "the avenger of all suppliants and foreigners in distress"); the suitors (passim; 21.3, XXI ¶3).
   - Commedia: Ptolomea, the traitors to guests (Inf. 33.124–135); the exile's dependence on others' tables (Par. 17.58–60).
9. **The suppliant.**
   - Roles: suppliant, supplicated, gesture (knees), petition, outcome.
   - Odyssey: Arete (7.142–171, VII ¶12–13); deliberation over Nausicaa's knees (6.141–149, VI ¶13); Leiodes refused and killed (22.310–329, XXII ¶31–33).
10. **Trial and temptation by delay.**
    - Roles: tempter, tempted, warner or rescuer, countermeasure, cost of yielding.
    - Odyssey: the Sirens (12.39–54, 12.165–200; XII ¶5, ¶14–16); the Lotus-eaters (9.94–95, IX ¶5); Calypso's offer of immortality (5.135–136, 5.203–224).
    - Commedia: the three beasts (Inf. 1.31–60); the Medusa threat (9.52–63); the Siren dream (Purg. 19.7–33); Casella's song rebuked by Cato (2.112–123); the wall of fire (27.34–36).
11. **Recognition.**
    - Roles: recogniser, recognised, concealment, sign, response.
    - Order: concealment precedes the sign, and the sign precedes recognition.
    - Odyssey: scar (19.392–475, XIX ¶25–29); Argos (17.290–327, XVII ¶27–30); son (16.186–219, XVI ¶19); bed test (23.173–206, XXIII ¶17–19); Laertes (24.331–346, XXIV ¶21).
    - Commedia: Brunetto through the burnt face (Inf. 15.22–30); Forese by voice (Purg. 23.40–48); Beatrice, "conosco i segni de l'antica fiamma" (30.48).
12. **Disguise.**
    - Roles: disguiser, disguised, unaware observers, unmasking.
    - Odyssey: Athena ages him (13.429–438, XIII ¶37); her own shape-shifting (13.221 onwards); the Cretan lies (13.256 onwards; 14.199 onwards).
    - Commedia: no cross-story twin; disguise is weak in Dante.
13. **Return and restoration.**
    - Roles: returner, home, usurpers, helper, restored order.
    - Odyssey: wakes not knowing Ithaca (13.187 onwards, XIII ¶19) through 22–24.
    - Commedia: the hoped return "con altra voce … con altro vello" (Par. 25.1–9); failed return at Inf. 26.136–142 and Purg. 1.130–132.
14. **Ascent by degrees.**
    - Roles: climber, step, purifier, mark.
    - Order: three steps (Purg. 9.94–102); seven Ps cut (9.112–114); on each terrace an angel, a beatitude and one P removed (12.97–99, 12.109–111, 12.133–136); "trasumanar" (Par. 1.70).
    - The Odyssey has no twin. Its reverse, a fall by degrees, is Hell.
15. **The beloved as goal.**
    - Roles: seeker, beloved, obstacle, motive.
    - Odyssey: Penelope over Calypso (5.215–224, V ¶18).
    - Commedia: Beatrice's name moves him through the fire (Purg. 27.34–36); prayer to Beatrice (Par. 31.79–90).
16. **The journey as moral education.**
    - Both works: suffering yields knowledge (Od. 1.3, "whose mind he learned"); "fatti non foste a viver come bruti" (Inf. 26.118–120).
17. **The frame narrator.**
    - Roles: requester, narrator, internal audience, narrated journey, frame closure.
    - Order: request (often for a name), self-identification, narration, closure by the audience's silence or reply.
    - Odyssey: 8.550–552, 9.19–20 (IX ¶2), 11.333–334 = 13.1–2 (XI ¶28, XIII ¶1).
    - Commedia: Virgil's request (Inf. 26.79–84); Ulysses' narration (26.90–142).

## 5. Proposed gold cases for the dissection evaluation set

Each case: location; expected pattern; role bindings; near miss(es) that must **not** be labelled with it.

1. **Od. 11.23–50 (XI ¶2).** Descent/consultation. Traveller Odysseus; rite the trench and blood; first speaker required: Teiresias. *Near miss:* Od. 10.490–540 (XI ¶1 continues it) is the *instruction* for the descent, not the descent itself.
2. **Inf. 3.1–9 and 3.82–99.** Descent threshold. Inscription, ferryman Charon, guide Virgil, traveller Dante. *Near miss:* Inf. 2.31–33 (precursors cited) is doubt before the call, with no threshold crossed.
3. **Od. 11.204–208 (XI ¶15) and Purg. 2.76–84 (cross-story).** Failed embrace. Shade Anticleia / Casella; count three; outcome empty hands. *Near miss:* Purg. 21.130–136. Statius kneels to clasp Virgil's feet and is stopped before trying; it is homage, not a failed embrace.
4. **Od. 11.568–571 (XI ¶48) and Inf. 5.4–15.** Judge of the dead. Judge Minos; Dante adds "assigns place". *Near miss:* Inf. 3.82–129. Charon ferries and rebukes but does not judge.
5. **Inf. 28.139–142, plus Inf. 20.10–15 and 37–39.** Punishment fitting the crime. Sinner Bertran / the soothsayers; crime division / seeing ahead; punishment head severed / head turned back. *Near misses:* Od. 11.582–600, Tantalus and Sisyphus, are punished but no crime is stated. Od. 11.576–581, Tityos, names his crime (violence to Leto) but the text states no correspondence. Label these "punishment for a named crime" at most.
6. **Inf. 5.52–69.** Catalogue of the dead. Presenter Virgil; entries Semiramis, Dido, Cleopatra, Helen, Achilles, Paris, Tristan, each with a fate. Cross-story: Od. 11.225–332 (XI ¶18–27), where the presenter is the viewer himself. *Near miss:* Inf. 4.86–90, where four poets are introduced as a group to greet Virgil; that is a reception, not a catalogue of fates.
7. **Od. 9.259–280 (IX ¶16–17).** Hospitality violated. Guest Odysseus; host Polyphemus; guarantor Zeus "of strangers"; offence: refusal and eating the guests. *Near miss:* Od. 7.139–171, the Phaeacians, is hospitality *honoured* (label honoured, never violated).
8. **Inf. 33.124–135.** Violated hospitality, punished (traitors to guests in Ptolomea). Roles bind sinner, betrayed guest and a soul that falls before death. *Near miss:* Inf. 32.124–33.90, Ugolino's gnawing, is treachery to country and party, and is cannibal imagery without a host–guest relation.
9. **Od. 7.142–171 (VII ¶12–13).** The suppliant. Suppliant Odysseus; supplicated Arete; gesture: hands on knees; petition: conveyance home; outcome granted. *Near miss:* Od. 6.141–149. He deliberates and chooses *not* to clasp Nausicaa's knees. That is supplication by speech, so mark the gesture absent.
10. **Od. 19.392–475 (XIX ¶25–29).** Recognition by a bodily sign. Recogniser Eurycleia; recognised a disguised Odysseus; sign the scar. The backstory (19.393–466, ¶28) is an embedded flashback *inside* the recognition. *Near miss:* Od. 17.290–327, Argos, is recognition with no test and no sign handled. Label recognition, never "test".
11. **Purg. 23.40–48.** Recognition despite disfigurement, by voice. Recogniser Dante; recognised Forese; sign his voice. *Near miss:* Inf. 6.40–42, where Ciacco is *not* recognised (attempt, no recognition).
12. **Od. 23.173–206 (XXIII ¶17–19).** Recognition by a test of a shared secret. Tester Penelope; secret the bed built on the olive stump; closing formula 23.205–206 = 24.345–346. *Near miss:* Od. 24.331–346, Laertes, which is recognition by signs offered rather than a test set.
13. **Od. 9.1–12.453, with the frame at 11.333–334 and 13.1–2.** Frame narrator. Narrator Odysseus; audience the Phaeacians; request 8.550–552. Cross-story: Inf. 26.79–142. *Near misses:* Od. 8.499–520 is Demodocus singing Odysseus's past in the third person: a song within the story, not self-narration. Od. 14.192–359, the Cretan tale, is first person but false. Label it disguise.
14. **Od. 12.165–200 (XII ¶14–16) and Purg. 19.7–33 (cross-story).** The song that holds the traveller back. Tempter the Sirens / the Siren-hag; tempted Odysseus / Dante; countermeasure wax and bonds / unmasking by the holy lady and Virgil; warner Circe (12.39–54). *Near miss:* Od. 8.83–92, where Demodocus's song makes Odysseus weep but holds no one back.
15. **Od. 11.100–137 (XI ¶7–9) and Par. 17.55–60.** Prophecy by the dead. Prophet Teiresias / Cacciaguida; foretold ordeal: the suitors and the oar / exile and the bread of others. *Near miss:* Od. 11.441–443, Agamemnon's advice about wives, is counsel, not prophecy.

## 6. Notes for the design

- **Patterns as relations, for the owner's TensorLogic request.** Each pattern above is already a typed relation signature: roles as arguments, ordering as precedence relations over story positions. For example:
  - `FailedEmbrace(t, s) ← Traveller(t), Shade(s), Knows(t, s), Reach(t, s, k), k = 3, EmptyHanded(t)`
  - `Before(recognise, reach)`

  That shape maps directly onto Domingos's tensor equations (arXiv:2510.12269), with relations as Boolean tensors over typed domains and rules as joins followed by a projection. Recombination then becomes rebinding the roles to a new book's elements, with the precedence constraints checked against D25's story order.
- **Alias table.** The minimum:
  - Ulysses = Odysseus; Minerva = Athena; Jove = Zeus; Neptune = Poseidon; Mercury = Hermes;
  - Proserpine = Persephone; Hercules = Heracles; Juno = Hera;
  - Butler's spellings Euryclea and Leiodes;
  - Longfellow's "Virgilius" = Virgil.

  Store it as reviewed data, not model output.
- **Keyword traps.** Detection must not rest on surface words: "contrapasso" never appears in Longfellow ("counterpoise"), Butler never writes "xenia", and "Siren" is literal in both works while the pattern is not.

## Sources

- Project Gutenberg licence §1.C and §1.E, and the old Small Print Ver.04.29.93: read in the downloaded files; also [gutenberg.org/policy/license](https://www.gutenberg.org/policy/license) and [permissions](https://gutenberg.org/policy/permission.html)
- GITenberg repositories listed in section 2, through `raw.githubusercontent.com` and `git ls-remote`; [PerseusDL/canonical-greekLit](https://github.com/PerseusDL/canonical-greekLit) (Murray 1919, CC BY-SA 4.0)
- [Wikipedia, *Divine Comedy*](https://en.wikipedia.org/wiki/Divine_Comedy) (100 canti, 14,233 lines, *stelle*); [Irish Times on its structure](https://www.irishtimes.com/science/2023/01/19/cosmology-of-dante-alighieris-divine-comedy-a-celestial-revelation)
- de Jong's narratological commentary on the *Odyssey* ([Cambridge sample](https://assets.cambridge.org/97805214/64789/sample/9780521464789ws.pdf)); [Princeton outline](https://www.princeton.edu/~aford/od.html); [Bibliomania on narrative technique](https://www.bibliomania.com/1/7/189/2456/29060/1.html)
- Lord's return pattern: [Oral Tradition / Indiana review](https://scholarworks.iu.edu/journals/index.php/tmr/article/view/14376), [Foley, *Traditional Oral Epic*](https://publishing.cdlib.org/ucpressebooks/public/book/traditional-oral-epic-the-odyssey-beowulf-and-the-serbo-croation-return-song.html), [CHS, *The Odyssey*](https://chs.harvard.edu/chapter/8-the-odyssey-pp-158-185/)
- Reece, *The Stranger's Welcome* (hospitality type-scene): [Classical Review](https://resolve.cambridge.org/core/journals/classical-review/article/homeric-hospitality-steve-reece-the-strangers-welcome-oral-theory-and-the-aesthetics-of-the-homeric-hospitality-scene-michigan-monographs-in-classical-antiquity-pp-vii264-ann-arbor-university-of-michigan-press-1993-cased-37/11976D6BACDD5A80B392917D4C240BC9), [DBU handout](https://www3.dbu.edu/mitchell/hospital.htm)
- Dante and Homer: [Danteworlds, Inf. 26](https://danteworlds.laits.utexas.edu/textpopup/inf2601.html), [Cambridge Guide to Homer](https://www.cambridge.org/core/books/abs/cambridge-guide-to-homer/dante-and-homer/F3411BBFC43CC24D23DDA93D82351F81), [Danteworlds, Ante-Purgatory](https://danteworlds.laits.utexas.edu/purgatory/01antepurgatory.html)
- Domingos, *Tensor Logic: The Language of AI*, [arXiv:2510.12269](https://arxiv.org/abs/2510.12269)
- Repository precedent: `docs/prose-check-corpus.md`, `scripts/prose-corpus/build-corpus.mjs`, `tests/helpers/banned-framework-terms.ts`
