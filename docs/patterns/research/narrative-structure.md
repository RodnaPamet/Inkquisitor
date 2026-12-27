> **A research record of 27 December 2026, not maintained.** Written for the story patterns phase ([`../ROADMAP.md`](../ROADMAP.md)) by one of four research agents. It records what was found and how sure each finding is; where it differs from the build specification or `docs/ROADMAP.md`, those win.

# Prior art and licensing for a story-pattern library (fiction and non-fiction)

**Network note.** arxiv.org, alphaxiv.org and dbu.edu could not be reached from this session (DNS refused). I could not read the Tensor Logic paper itself, so its mechanics below come from its abstract (as search returned it) and my own reading of it. Please check them against the paper. Any claim marked "unverified" rests on a search summary or a third-party aggregator, not on a primary record.

## 1. Bottom line

- **Every school below breaks a text into roles, typed events and relations that are ordered or nested.** They differ in the size of the unit and in how strict the grammar is. None gives a vocabulary that covers fiction and argument together without its own jargon. An original vocabulary of about nine unit types, mapped onto the bible's existing nouns, covers all of them (section 5).
- **Legally there are three layers.** (a) A structural idea is free: 17 U.S.C. §102(b) and *scènes à faire* exclude ideas, systems and stock incidents ([idea–expression](https://en.wikipedia.org/wiki/Idea%E2%80%93expression_distinction), [Iowa IP text](https://pressbooks.uiowa.edu/intro-ip/part/the-idea-expression-dichotomy/)). (b) The text of an index, translation, dataset or wiki is copyrighted or licensed. (c) A framework's name can be a registered mark.
- **What must not be imported:** the Thompson Motif-Index and ATU entries, TV Tropes, the RST Discourse Treebank, or the modern translations of Homer and Dante.
- **What is free to use:** the Greek and Italian originals; Butler's, Murray's, Longfellow's, Cary's and Norton's translations; Polti's French original and its 1916–1921 English translation; *Plotto* (1928); and ProppLearner's data (CC BY 4.0).
- **Tensor Logic fits the pattern model directly.** A role becomes an index, a relation a sparse Boolean tensor, a pattern a rule whose body is a join over shared indices, and matching a pattern is evaluating that rule. Exact matching is deduction at temperature zero; "this scene resembles that one" is reasoning in embedding space.
- **The banned-name scan needs new entries, and the pattern library's own seed files need to be in its population** (section 4).

## 2. Prior art, unit by unit

| School | Unit it decomposes into | How composable | What is free, what is not |
|---|---|---|---|
| **Propp** (1928): 31 functions, 7 *dramatis personae* | A function is an action defined by its place in the plot, with a sphere of action (role) | A fixed linear order; "moves" can repeat and nest. Good for one genre, rigid elsewhere | Russian original 1928: US public domain since 2024. The English translations (1958; 1968 2nd ed.) are © American Folklore Society and Indiana University ([copy with © page](https://www.buffalo.edu/content/dam/www/advancement/loyalblues/bookclub/MorphologyoftheFolktale.pdf), [Propp](https://en.wikipedia.org/wiki/Vladimir_Propp)). The English function labels are the translator's words |
| **Greimas**: actantial model | Six actants on three axes (subject/object, sender/receiver, helper/opponent) | Highly reusable: any character fills any actant per sequence | An idea; the labels are generic English words ([LHN, narratology](https://www.lhn.uni-hamburg.de/node/48.html)) |
| **Lévi-Strauss**: mythemes (1955) | Sentence-level "bundles of relations", grouped into columns of opposition | Paradigmatic, not sequential: good for thematic oppositions across stories | An idea ([essay](https://publish.iupress.indiana.edu/read/5635014a-a2f1-42b5-a4c3-db142fed114b/section/3367ec45-ffd4-454e-b91b-146ee4264c89), [summary](https://www.wikipedia.org/wiki/Structuralist_theory_of_Mythology)) |
| **Todorov** (*Grammaire du Décaméron*, 1969), **Bremond** | Propositions (agent + predicate); equilibrium → disruption → new equilibrium; cycles of improvement and decline | Sequences chain, embed and alternate: Bremond's three composition modes | An idea |
| **Barthes**: S/Z's five codes; nuclei and catalysers | Lexias read through the action, enigma, semic, symbolic and cultural codes | Codes interleave over one text, so they are layers, not units | An idea ([S/Z](https://en.wikipedia.org/wiki/S/Z)) |
| **Genette**: order, duration, frequency, mood, voice | Not story units: the relation of telling to story (anachrony, pace, repetition, focalisation, narrative level) | Orthogonal attributes of any sequence; narrative levels give embedding | An idea ([Genette](https://Www.wikipedia.org/wiki/Gerard_Genette)) |
| **Thompson Motif-Index; Aarne–Thompson–Uther index** | A motif (a recurrent element, roughly 46k entries); a tale type, a recurring combination of motifs | Tale type = motif bundle; co-occurrence data exists | **The entries are copyrighted text**: Indiana University Press 1955–58, now an InteLex database ([IU](https://libraries.indiana.edu/motif-index-folk-literature)); Uther 2004, revised 2024, FF Communications ([FFC](https://folklorefellows.fi/wp-content/uploads/FFC-284-286-Uther-2024-Introductions.pdf)). The "tidy" repository [trilogy](https://github.com/j-hagedorn/trilogy) is CC BY-SA but states only vaguely that "permissions have been granted"; do not import it |
| **Homeric type-scenes** (Arend 1933; Parry, Lord; Reece 1993 on hospitality) | A recurrent scene with fixed, optional and variable elements: arrival, notice, rise, take the hand, welcome, take the spear, seat, bath, meal, ask the name, gifts, escort onward | **The best fit for reuse.** A scene is a template whose elements may be omitted, expanded, reordered or **inverted** (Polyphemus, the suitors) | An idea; the scholarship is copyrighted ([Reece review](https://resolve.cambridge.org/core/journals/classical-review/article/homeric-hospitality-steve-reece-the-strangers-welcome-oral-theory-and-the-aesthetics-of-the-homeric-hospitality-scene-michigan-monographs-in-classical-antiquity-pp-vii264-ann-arbor-university-of-michigan-press-1993-cased-37/11976D6BACDD5A80B392917D4C240BC9), [Purdue handout](https://www.cla.purdue.edu/academic/english/the-big-read/documents-resources/teaching-related/odyssey-xenia.pdf)). Foley's return pattern (absence, devastation, return, retribution, wedding), shared by the Odyssey and South Slavic return songs ([Foley](https://publishing.cdlib.org/ucpressebooks/public/book/traditional-oral-epic-the-odyssey-beowulf-and-the-serbo-croation-return-song.html), [doubled pattern](https://classics-at.chs.harvard.edu/classics14-jensen)), is a story pattern a level above the type-scene |
| **Ring composition** (Whitman; Douglas, *Thinking in Circles*) | A B C … C′ B′ A′: meaning sits at the centre | A symmetry constraint over a sequence, not a unit of its own | An idea ([summary](https://www.cognitive-edge.com/the-serpent-and-the-blog-ring-composition/)) |
| **Lehnert's plot units** (1981) | Affect states (+, −, mental) linked by motivation, actualisation, termination and equivalence; plot units are configurations of them ("loss", "resolution", "retaliation") | Units overlap and share states, so the plot is a graph. Composable by construction | An idea ([paper](https://people.cs.pitt.edu/%7Ewiebe/courses/CS3730/Spring2013/lehnert1981.pdf); automatic extraction: [Goyal et al. 2010](https://preview.aclanthology.org/fix_video/D10-1008.pdf)) |
| **Story grammars** (Rumelhart, Mandler & Johnson, Thorndyke) | Setting, episode, initiating event, reaction, attempt, outcome, as rewrite rules | Recursive (an episode holds episodes), but too rigid for literature | An idea |
| **Elson's story intention graph / DramaBank** (2012) | Goals, plans, attempts, outcomes and affect per agent, mapped to text spans | Agent-relative; supports analogy between stories | Corpus licence not found: treat it as unusable until confirmed ([LREC](https://aclanthology.org/L12-1515/), [PersonaBank](https://arxiv.org/pdf/1708.09082)) |
| **Chambers & Jurafsky narrative chains and schemas** (2008, 2009) | Verb + protagonist role; a schema is a set of typed events sharing typed participants | Learned and unsupervised; scripts, not literary structure | An idea ([2008](https://aclanthology.org/P08-1090/), [2009](https://aclanthology.org/P09-1068/)) |
| **ProppLearner** (Finlayson) | 15 Russian tales, 18 annotation layers, Propp functions included | An evaluation set for move tagging | **Data CC BY 4.0** (the article itself is NC) ([DSpace](https://dspace.mit.edu/handle/1721.1/100054), [paper](https://users.cs.fiu.edu/%7Emarkaf/doc/j3.finlayson.2015.dsh.llc.fqv067_archival.pdf)) |
| **MINSTREL** (Turner) | Story fragments in a case library; transform–recall–adapt methods (TRAMs) | **Direct prior art for cross-story recombination**: transform a query, recall a fragment, adapt it back | An idea ([Minstrel Remixed](https://ojs.aaai.org/index.php/AAAI/article/view/8160), [Turner](https://escholarship.org/content/qt63w1s751/qt63w1s751.pdf)) |
| **Structure mapping** (Gentner; MAC/FAC) | Relational structure; analogy is a one-to-one mapping that prefers higher-order (causal) relations | A cheap vector filter, then a structural matcher: the retrieval design a pattern search needs | An idea ([SME](https://www.qrg.northwestern.edu/ideas/smeidea.htm), [MAC/FAC](https://www.qrg.northwestern.edu/papers/Files/QRG_Dist_Files/QRG_1994/Forbus_1994_MAC_FAC_Model_Similarity-Based_Retrieval_CogSci-v2.pdf)) |
| **Emotional arcs** (Reagan et al. 2016) | A sentiment trajectory; six dominant shapes over Project Gutenberg fiction | An arc attribute, not structure | Open access ([EPJ](https://link.springer.com/10.1140/epjds/s13688-016-0093-1)) |

**Recent work with language models (2023–2026).**

- **Function tagging from plain text.** Gervás and Méndez tag Propp functions from plain synopses, zero- and few-shot ([Text2Story 2024](https://ceur-ws.org/Vol-3671/paper12.pdf)). Ma et al. redesign 34 Propp-derived functions for Chinese web fiction and use about 1.0k annotated pieces to evaluate how models understand and generate plot ([2026](https://arxiv.org/html/2603.14430v1)).
- **Motif detection.** Models detect ATU motifs across Cinderella variants ([2025](https://arxiv.org/pdf/2510.18561)). GOLEM labels motif usage in news and finds few-shot models weak at it ([LREC-COLING 2024](https://aclanthology.org/2024.lrec-main.689.pdf)).
- **Story analogy.** StoryAnalogy reports about 30 % accuracy for ChatGPT against more than 85 % for humans on story-level analogy ([EMNLP 2023](https://aclanthology.org/2023.emnlp-main.706); dataset licence unverified, [repo](https://github.com/loginaway/StoryAnalogy)). For the library this means analogical matching must stay a suggestion a person confirms.
- **Generation from structure.** Agents' Room splits writing into planning agents over plot, character, conflict and setting ([ICLR 2025](https://proceedings.iclr.cc/paper_files/paper/2025/hash/0fbc8a83d93dd8021a4dd8d2d34138eb-Abstract-Conference.html)). STORYTELLER plans plot as subject–verb–object nodes ([ACL Findings 2025](https://aclanthology.org/2025.findings-acl.1071/)). Under D3, Inkquisitor would use only the planning half: a recombined pattern becomes bible and plot-board proposals, never prose.

**Non-fiction.**

- **Toulmin** (1958): claim, data/grounds, warrant, backing, qualifier, rebuttal. A local unit; the warrant is the inference licence ([Verheij](https://www.ai.rug.nl/~verheij/publications/pdf/toulmin2009.pdf), [ICAR](https://icar.cnrs.fr/dicoplantin/layout-of-argument-toulmin-e/)).
- **Rhetorical Structure Theory** (Mann & Thompson 1988): a tree of spans joined by nucleus–satellite or multinuclear relations such as elaboration, concession, evidence and background. Recursive and composable ([SFU](https://www.sfu.ca/rst/01intro/intro.html)). Its treebank is under the LDC user agreement, not an open licence ([LDC2002T07](https://catalog.ldc.upenn.edu/LDC2002T07)).
- **Walton's argumentation schemes**: reusable inference templates, each with critical questions that move the burden of proof. In the Argument Interchange Format, a scheme is a typed node in an argument graph ([review](https://journals.sagepub.com/doi/10.3233/AAC-210020), [AIF](https://pure.mpg.de/pubman/item/item_3020415_5/component/file_3045404/AIJ2007.pdf)).
- **Swales' moves for a research introduction**: establish a territory, establish a niche, occupy it. A move sequence for a genre ([CARS](https://en.wikipedia.org/wiki/CARS_model), [Purdue OWL](https://owl.purdue.edu/owl/general_writing/the_writing_process/organization_CARS_Model.html)).

## 3. The seed texts and their licensing

- **Originals.** Homer's Greek and Dante's Italian are in the public domain everywhere.
- **Free translations.** Butler (1900, d. 1902), A. T. Murray's Loeb (1919, d. 1940), Longfellow (1867, d. 1882), Cary (1814, d. 1844) and Norton (1891–92, d. 1908) are public domain in the US and, by life + 70, in the EU, where the operator is.
- **Not free.** Fagles, Fitzgerald, Wilson, Mandelbaum, Hollander, Kirkpatrick, Ciardi and Sayers are copyrighted.
- **Project Gutenberg copies.** Strip every Project Gutenberg reference and its licence before the text is stored. The Project Gutenberg name is a registered mark with royalties for commercial use, the stripped text is free under US law, and Gutenberg gives no assurance about any other country ([licence](https://www.gutenberg.org/policy/license.html), [permissions](https://gutenberg.org/policy/permission.html)).
- **Citations.** Cite by book and line (Odyssey) or canto and line (Commedia), so a pattern's evidence does not depend on one translation.
- **Patterns the two texts give at once, across stories:**
  - **Consulting the dead.** Odyssey 11 is a summoning at the threshold, not a true descent. Aeneid 6 descends. The Inferno makes the descent the frame of the whole poem ([katabasis](https://Www.wikipedia.org/wiki/Katabatic), [Louden](https://www.cambridge.org/core/books/homers-odyssey-and-the-near-east/catabasis-consultation-and-the-vision/9EAA13FAD8B84717D71257E3AD753EC2)). Roles: a traveller, an instructor or guide (Circe and Tiresias; Virgil), the shades. Moves: instructed, rite or threshold, shades approach, recognition, the shade's own story, prophecy of the traveller's future, a request to be remembered, departure.
  - **The guest bond.** Its rite in the Odyssey; its violation (Polyphemus, the suitors); and the Commedia's sentence on traitors to guests (Inferno 33, Ptolomea). The same bond appears with a rite, an inversion and a consequence.
  - **Recognition by a token.** The scar and the bed in the Odyssey; the shades Dante recognises.
  - **The embedded tale.** Odyssey 9–12; Francesca's story, and Ulysses's last voyage in Inferno 26. Inferno 26 is itself a precedent for recombining a figure across stories.
  - **"The penalty mirrors the fault."** Dante's own *contrapasso* (Inferno 28) is a reusable constraint on a world's rules.
- **Free reference catalogues.** Polti (French 1895 on Gutenberg; English 1916–21 on archive.org) and *Plotto* (1928) are combinatorial plot catalogues now in the US public domain ([Polti](https://www.gutenberg.org/ebooks/72036), [Polti EN](https://archive.org/details/thirtysixdramati00polt/page/n3), [Cook](https://onlinebooks.library.upenn.edu/webbin/who/Cook%2c%20William%20Wallace%2c%201867%2d1933)). They can be studied as prior art; their text should still not be shipped as the product's vocabulary.

## 4. Names: what the scan should add, and what to send to counsel

The list today is Save the Cat, Hero's Journey, Monomyth, Snowflake, Story Grid, Seven-Point, Story Circle/Dan Harmon, Freytag, Fichtean and Dramatica. **Hero's Journey stays.** A Joseph Campbell Foundation filing for THE HERO'S JOURNEY (serial 75459365, 1998) appears on an aggregator; its status is unverified ([Justia](https://trademarks.justia.com/owners/joseph-campbell-foundation-580913)).

**Add to the scan (sold methods, or marks found).**

- *The Pyramid Principle*, *Minto* and *SCQ/SCQA*: an aggregator lists US marks THE PYRAMID PRINCIPLE, MINTO and SCQ for Barbara Minto, and an Australian registration ([Justia](https://trademarks.justia.com/owners/minto-barbara-881609), [AU 757088](https://www.trademarkelite.com/australia/trademark/trademark-detail/757088/THE-PYRAMID-PRINCIPLE)). A non-fiction feature is exactly where these would slip in.
- *Writer's Journey* (Vogler's book and courses), and Vogler's capitalised archetype labels *Threshold Guardian*, *Herald* and *Shapeshifter*. The word "mentor" is free: Mentor is a character in the Odyssey.
- *TV Tropes*: a mark, and content under CC BY-NC-SA since 2012, so unusable commercially. Its fork All The Tropes is CC BY-SA, whose share-alike would attach to a shipped library, so avoid it too ([TV Tropes](https://wikipedia.com/wiki/Tvtropes), [ATT](https://Allthetropes.org/wiki/All_The_Tropes:Content_Usage_Guidelines)). The word "trope" itself is general English.
- *Seven Basic Plots* (Booker), *Anatomy of Story* and *22 steps* (Truby), *Story Genius*, *Story Engineering*, and anything branded with Pixar.

**Send to counsel (no mark found, but each is an authored, named method).**

- *Story Spine* (Kenn Adams; no trademark found, [WUNC](https://www.wunc.org/2026-06-23/meet-the-creator-of-the-story-spine-an-8-sentence-tool-to-create-and-analyze-stories)).
- *MICE Quotient* (unverified).
- *They Say / I Say* (a book title).
- Whether bare ATU or Motif-Index numbers may be shown as references without their descriptions.

**Scholars' names.** Propp, Greimas, Lévi-Strauss, Todorov, Bremond, Barthes, Genette, Toulmin, Walton, Swales (and "CARS"), Mann & Thompson and Lehnert carry low brand risk. Keep them out of product labels, under hazard 3's rule that labels are written by us, and credit them in docs and NOTICE-style acknowledgements. A function labelled "Villainy" or "Donor" reuses a translator's wording.

**Free, like Kishōtenketsu.** Type-scene, ring composition, katabasis, nekyia, nostos, xenia, recognition (anagnorisis), frame tale, in medias res, contrapasso. These are scholarly or genre terms with no author brand.

**Scan population.** The pattern library's seed patterns, role and move labels and descriptions must join `tests/unit/framework-names.test.ts`'s population.

## 5. Recommended vocabulary Inkquisitor could own

Nine unit types, each original and neutral, each mapped to a bible noun the product already has, so that instantiating a pattern yields **proposals** under rule 1, never prose (D3).

1. **Role.** A typed slot: kind (character, faction, setting, object), cardinality, and constraints such as "outsider to the place" or "alive". It covers Propp's personae and Greimas's actants. Bound to a `BibleElement`.
2. **Move.** A typed event over roles, `move(name; roleA, roleB…)`, carrying for each role a change of state (+, −, intends; after Lehnert) and a cause link to earlier moves. It covers functions, plot-unit states and narrative-chain events. It becomes a `PLOT_BEAT` or `TIMELINE_EVENT`, placed in the story order.
3. **Tie.** A relation between roles that holds over a span (kinship, guest bond, oath, debt, rivalry, authority) and that moves create, strain or break. It covers Greimas's axes and the hospitality bond. It becomes a `BibleRelation`.
4. **Sequence.** Moves in order, each marked required, optional, repeatable (1..n) or one-of, with shared role variables. A small regular grammar, which keeps matching decidable and bounded.
5. **Scene form.** A sequence bound to one place and time that recurs (the type-scene). A **variant** records which steps were omitted, expanded, reordered or **inverted**: a guest-welcome done as its violation.
6. **Arc.** One role's state trajectory across a sequence: a lack resolved, a decline, the reversal of a belief.
7. **Frame.** Embedding: a pattern told inside another, with a teller role and a listener role. It carries telling attributes in neutral words: told out of order, pace, repeated telling, whose view, which teller. These cover Genette's categories and Barthes's layers. Odyssey 9–12 and the shades' stories are frames.
8. **Constraint.** A rule over slots and moves, of three kinds: a world rule ("the penalty mirrors the fault"), a limit ("the guide cannot pass beyond the second realm"), or a symmetry (the ring: A B C B′ A′).
9. **Token** (motif). A concrete recurring element (scar, bow, bed, a repeated image) attached to moves as evidence or echo. Story-level open promises reuse `StoryThread` (PROMISE, CLUE, OPEN_QUESTION) rather than a new noun.

**Parameterisation.** A pattern is a *signature* (its role slots, with kinds and constraints), a *body* (moves, ties, constraints and sub-pattern holes over those variables), and *evidence* (canonical citations into each source in which it was found). An instance is a binding of slots to bible elements, which may be partial. **An unbound slot becomes a frontier question** ("Who guides them across?"), so recombining a pattern feeds the existing reverse-prompting interview instead of inventing content.

**Composition operators**, each checked by unifying slot kinds and requiring the constraints to stay jointly satisfiable:

- **Expand**: a move becomes a sub-pattern.
- **Chain**: sequences in series, with a binding map between them.
- **Braid**: two strands interleaved, like the Telemachy beside Odysseus's own.
- **Frame**: one pattern told inside another.
- **Overlay**: one element plays roles in two patterns.
- **Vary**: invert, omit or repeat steps.
- **Wrap**: the ring constraint.

Trans-story recombination is chaining or overlaying patterns whose evidence comes from different sources, with a cast bound once, as MINSTREL's adapt step did.

**How Tensor Logic carries it** (to be checked against [the paper](https://arxiv.org/abs/2510.12269), which I could not read here). Domingos's single construct is the tensor equation: a relation is a sparse Boolean tensor, and a Datalog rule is a join over shared indices followed by a projection, the same operation as an Einstein summation (in the paper's style, `Aunt[x,z] = H(Sister[x,y] Parent[y,z])`). The mapping:

- roles are indices;
- ties and moves are tensors over role indices plus a story-order index;
- a pattern is a rule whose body is its moves, ties and constraints;
- detecting a pattern in a dissected story is evaluating that rule;
- composing patterns is substituting one rule's head into another's body.

At temperature zero the match is exact deduction. With elements embedded, a higher temperature gives analogical matches, "behaves like a guide". That is MAC/FAC's design: the pgvector neighbours filter, the structural join confirms. Given StoryAnalogy's numbers, an analogical match should only ever be SUGGESTED and confirmed by a person.

In practice, Inkquisitor can implement these semantics as Postgres tables (relation tuples), SQL joins and pgvector, with no new dependency. No Tensor Logic implementation or licence could be checked. "Tensor Logic" is an engineering term and not a craft brand, but it is best kept out of product wording.

**Non-fiction in the same vocabulary.**

| Unit | In non-fiction |
|---|---|
| Role | The reader, the opposing view, an authority, the subject studied |
| Move | Claim, give a reason, cite evidence, define, illustrate, concede, answer an objection, qualify |
| Tie | Supports, attacks, elaborates, contrasts: RST and AIF edges, spans nucleus or satellite |
| Constraint | The warrant: the inference a scheme licenses, with its critical questions as checks an instance must answer (Walton) |
| Sequence | The opening's three moves: the field, the gap, this work's place in it (Swales' sequence in neutral words) |
| Arc | The reader's belief from doubt to conviction |
| Frame | A case study or anecdote told inside the argument |
| Thread | The **reader promise**: a question the opening poses, which `StoryThread`'s PROMISE already models (planted, then paid) |

**Rule 9 hooks.** Move tagging can be evaluated on ProppLearner (CC BY 4.0, mapped to the neutral labels). The two seed dissections need their own evaluation sets, built from the public-domain texts with canonical citations.

**Questions for the owner that follow from this research:**

- **Which library a pattern lives in.** Platform-level seed patterns from public-domain texts versus each workspace's private dissections of its own manuscripts (rule 4).
- **No expression in a shared pattern.** Whether a pattern drawn from a copyrighted book an author owns may ever leave their workspace. My recommendation: never with any of its text, only the abstract structure.
- **The scan additions above.**
