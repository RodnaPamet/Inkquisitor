# The gold report's excerpts: where they come from

Internal provenance for the excerpts the gold report reads (Phase 8.1; D11, D53, D68, D71). Not published: the help
site publishes `docs/user/` alone (`site/manifest.json`), and nothing here is author-facing. The report itself is
`src/lib/patterns/dissect/evals/gold-report.ts`; the set is `gold-set.json` beside it, loaded by `gold-set.ts`.

## The two sources

Both texts are in the public domain in the United States: Longfellow's translation of the Divine Comedy (1867) and
Samuel Butler's prose Odyssey (1900, the 1922 edition). They are read from the GITenberg mirrors, each at a pinned
commit, and refused unless their bytes have the pinned SHA-256:

| work | file | URL | commit | SHA-256 |
|---|---|---|---|---|
| Divine Comedy (Longfellow) | `1004.txt` | https://raw.githubusercontent.com/GITenberg/Divine-Comedy-Longfellow-s-Translation-Complete_1004/b8c141a2936da33a2cce3e47fbd7827bc5297958/1004.txt | `b8c141a2936da33a2cce3e47fbd7827bc5297958` | `1027a101aebb0902ce1a767267e5ee4090549042cc8ccce810762ec379b431ad` |
| Odyssey (Butler) | `1727.txt` | https://raw.githubusercontent.com/GITenberg/The-Odyssey--13-Rendered-into-English-prose-for-the-use-of-those-who-cannot-read-the-original_1727/e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53/1727.txt | `e8bd1a3c58a5833f2a0deeb9aa9ed8e307511d53` | `e8adbea2fc5284d1eeb338bc2fa2b937084608700f0058b69fe03feef23fb568` |

Only the excerpts below are kept in the repository; the whole files never are. Nothing of the archive's header, footer,
licence or name survives in an excerpt.

## How they are cut

`scripts/patterns/build-gold-excerpts.js` fetches each file once (or reads local copies with `--from <directory>`),
verifies its SHA-256 before using a byte of it, and applies the strip of the roadmap's 8.2 "TEXTS (D53)" to the whole
file, then cuts the excerpts. Its header is the specification; in short:

- both files are CRLF, and every line ending is made LF first;
- the Divine Comedy keeps only its cantos, each from its heading to the next, the last ending at the APPENDIX line;
  the cantica header that closes the last canto of the Inferno and of the Purgatorio is dropped (and refused anywhere
  else), and so is the one translator's footnote the file holds (Purgatorio 26, Arnaut's Provençal rendered in
  English, with the `*` that marks its place), which 8.2's list does not name: 8.2's own strip must drop it too;
- the Odyssey keeps only its books, between the archive's start and end lines, each from its heading to the next, the
  last ending at the FOOTNOTES heading, with every `{n}` footnote marker removed, and Butler's editorial square
  brackets (around words he supplied, and around lines he took for an interpolation, one of which opens in Book XI ¶8
  and closes in ¶9) removed with their words kept, which 8.2's list does not name either: 8.2's own strip must drop them
  too; a paragraph's whitespace is collapsed to one space, and the book's argument is ¶0;
- what is kept is held to the remnant list (the archive's name and domain, "etext", the small print, the start and end
  markers, "produced by", "prepared by", the Digital Dante courtesy, its institute, the volunteers' names, `[Greek]`
  placeholders, `{n}` markers), and every canto's lines and every book's paragraphs are counted against the
  vocabulary's `CANTO_LINES` and `BUTLER_PARAGRAPHS`. A text that strips or counts otherwise writes nothing.

An Odyssey passage is cited by book and Butler's paragraphs, never by a line of the Greek (D53); a canto passage by
cantica, canto and line, counted among the canto's non-blank lines. An Odyssey excerpt is its paragraphs joined by one
blank line, a canto excerpt its lines joined by one line break. Each is at most 8,000 characters, one piece of the
dissection. Never edit an excerpt by hand: re-run the builder, and the loader recomputes every SHA-256.

## The excerpts

| id | unit | passage | characters | SHA-256 |
|---|---|---|---|---|
| g01a | od.11 | Butler XI ¶1–2 | 2,454 | `12424a83275640f634cf9edc2fedf7f792b144c563016bfe407d5298a03f9312` |
| g01b | od.10 | Butler X ¶40–45 | 3,391 | `88b9510a4436aee6ac9d6b4964aec60e090c32175b066c3b0dc02e3a7c175e52` |
| g02a | inf.3 | Inf. 3.1–21 | 830 | `083b4d60d96707aa8e6faa96434ae881b68424ad46bd94bf76e49d512f270039` |
| g02b | inf.3 | Inf. 3.82–129 | 2,049 | `aba3fd4a6c83360e803ec2b56ce13eb29f3a09a411dd8100c4fd25bcd5857954` |
| g02c | inf.2 | Inf. 2.25–48 | 1,018 | `051f135be961618c853f7572edb47c5a46f0afc1e27ecf89d46c3f40393d4ded` |
| g03a | od.11 | Butler XI ¶15–16 | 1,020 | `62ed6a664d7c2ceb52f381b065526a860861e97535feff032ae263e8c5c74a01` |
| g03b | purg.2 | Purg. 2.76–123 | 2,040 | `d2128c1428b96b704d10fac2084c6a540436c2be709203e2c7fdad1135db4cfd` |
| g03c | purg.21 | Purg. 21.118–136 | 811 | `2119c0443ba77f973b5e5a090862378a12a2b3fdc4ed6603346662f3f43521f7` |
| g04a | od.11 | Butler XI ¶48–52 | 1,774 | `a94426c92f71450f2c8426c1d437b3cc9aa085f3eba8137070e3852e73b0acb4` |
| g04b | inf.5 | Inf. 5.1–24 | 1,056 | `e7475581e38abff0940b4d6cee224454e8a70e1cc03f3235bdbe5da202aa7346` |
| g05a | inf.28 | Inf. 28.112–142 | 1,285 | `190bc9e7ac0d9a11825261ca360f0e882692036f35bbc1bfc67133ea6e4fa476` |
| g05b | inf.20 | Inf. 20.1–39 | 1,618 | `21a50c9cffa757b6707a244df85ad827ada51b00621e241de93da475d92c672a` |
| g06a | inf.5 | Inf. 5.49–72 | 1,012 | `9c1d29afd80e756a8b063a1f8edb9c6595289a5e1a010717eba798700b448449` |
| g06b | od.11 | Butler XI ¶17–22 | 2,597 | `c8c0ffe3610580c7a42824dfaa984574e779869535421d5c9ea2dae3abec3692` |
| g06c | inf.4 | Inf. 4.79–102 | 1,010 | `4abe61f69b3cf69c0243c198c7eaffe6141069304b5d5cdebc39a7a1d40afd82` |
| g07a | od.9 | Butler IX ¶14–19 | 3,913 | `6e401baf8d28444630abac06a8a1e0e8760a2483e2566a7968f748ec1d3c6cb8` |
| g07b | od.7 | Butler VII ¶14–16 | 1,415 | `46d313917766d4d74d55c61b6f210603186ef49982acaceb49966271e8a73fe0` |
| g08a | inf.33 | Inf. 33.109–150 | 1,770 | `a3d3d648ca6ad095b59df31ebbc9463422e4d248e59beb2d33f89e0ec514cec7` |
| g08b | inf.33 | Inf. 33.1–21 | 897 | `690a349c71bfa7e805d0bcfb9e51f8c46044ffa0ed5c23f6f58168adcd840deb` |
| g09a | od.7 | Butler VII ¶12–13 | 1,137 | `2f915388cee6d493b93da22004035838aecb34b8c8475110d1adb0ba49ffb096` |
| g09b | od.6 | Butler VI ¶12–13 | 2,715 | `6986b29e2f11309eff54ec1bfb08298998cba159ce3faebdb391d515a8b199b6` |
| g10a | od.19 | Butler XIX ¶25–29 | 4,781 | `baa35ca8c825864737258afb5955876faa78582613bcbde8a0d89b257d170b98` |
| g10b | od.17 | Butler XVII ¶27–30 | 1,693 | `7e0d5cd3fbaff5587f2e9e7d27eb6e93c9b28d715779f85ff46f9d710f905f60` |
| g11a | purg.23 | Purg. 23.37–60 | 1,020 | `b4d711b8b1787eefb14ab1486e800a63b32095e6743063fda36573634dc7915f` |
| g11b | inf.6 | Inf. 6.34–57 | 999 | `5722be68e1304ef5b1d05e482212e75f18add4a4db03cc5b13037714fc49e98c` |
| g12a | od.23 | Butler XXIII ¶17–19 | 3,021 | `a4b2274f5e76b1d81fd834d78e11f025f744d27fd3796f3d499ff1d42e9c0d0b` |
| g12b | od.24 | Butler XXIV ¶20–22 | 1,491 | `f6322eeb591b32b4af293ca17261baef6977f7a129d539cddee91e50be5395c3` |
| g13a | od.8 | Butler VIII ¶46–50 | 4,869 | `2123ccfef77dee0e9081ecc59c0aaefb814822b369208eb5a17638730f8ea269` |
| g13b | od.9 | Butler IX ¶1–2 | 1,879 | `35ecf5dc50ded5ed23a6d0771a0df76e6b59b4fdd8805b8ae64ebeb0ca706602` |
| g13c | od.11 | Butler XI ¶28–34 | 2,676 | `62559b52de79c52126c7ad8b381ddd92b8fcb34800f2d78d1b6f94ef0fb5c173` |
| g13d | inf.26 | Inf. 26.52–142 | 3,836 | `0c0a24e0e1166961852547f3e1c2f3167640d2829612c29988bbe2ef6617339c` |
| g13e | od.14 | Butler XIV ¶10–13 | 4,523 | `a9a3d16341655411fa2a7b47114e2ffd6e0305f1bc92b7214ea90a1b87a57081` |
| g14a | od.12 | Butler XII ¶14–16 | 1,678 | `6165bb6a2372767762422a16b18f9c7c082d89bbee26b5a8c2edd78221423d9c` |
| g14b | purg.19 | Purg. 19.1–33 | 1,377 | `fe35061b8e7c8992bf96c1a8e9beb7a54646cd8dfc314b51971cc53c4d568d51` |
| g14c | od.8 | Butler VIII ¶5–7 | 2,170 | `3ac8a5905b82a7b13518e8da7f730c97a5b752507bd66cd79f26c84337d4f6bf` |
| g15a | od.11 | Butler XI ¶6–9 | 2,392 | `3886709dcbfb499008c8eae35213cad0765c61cd81293578ce3ce3bd60f83e8d` |
| g15b | par.17 | Par. 17.13–69 | 2,429 | `3e4d9458fd462afc3da8ff876c3c1a56fee4afcc91331ac8630cf14fc3eb0c31` |
| g15c | od.11 | Butler XI ¶38 | 1,078 | `f2acf4a1003a750f83941adb33aca32a8398d9dd247d7df2c1bf1ce0d8714ade` |

## Where the ranges differ from the research's

The fifteen cases are the research's (`docs/patterns/research/two-works.md`, section 5). Several ranges are wider than
the research's lines so that every figure a reading must bind is named in its excerpt (D70's strict naming):

- Butler X ¶40–45: ¶40 names Circe; ¶43–45 is her instruction for the rite, not the rite;
- Butler IX ¶14–19: ¶14 for the Cyclops, ¶19 for the eating of the men;
- Butler VIII ¶46–50: Alcinous and his request for the stranger's name;
- Butler XI ¶28–34: the close of the telling, the listeners, and its resumption;
- Butler XIV ¶10–13: for Eumaeus, who asks, and the false tale that answers him;
- Inf. 26.52–142: Ulysses is named at the start;
- Par. 17.13–69: "O my beloved tree", the seer's alias;
- Inf. 5.49–72: "Master", the guide's alias.

Butler XII ¶14–16 is the roadmap's range (the pass, the Sirens' song and the men's rowing); an earlier draft of the set
widened it to ¶13, which it does not need. Case 14 is labelled by work: the Odyssey's Sirens TEMPT a hero who is
carried past, while the Purgatorio's Siren and Casella HOLD BACK BY SONG. Purg. 21.118–136 is homage between two shades,
kept for its near miss, not a failed embrace.

A DEVIATION FROM THE ROADMAP: case 14 does not list Casella's song (Purg. 2.112–123) among its own excerpts. Each
excerpt belongs to exactly one case (`gold-set.ts`), and that song is already read, whole, in case 3's g03b (Purg.
2.76–123), which expects HOLD_BACK_BY_SONG with Casella the singer and Dante and Virgil the travellers. Cutting the same
lines again as a g14 excerpt would read them twice, at a call's cost, for one more grade of the same move; so case 14's
Commedia half is the Siren (g14b) alone, and Casella's half of the contrast is read in g03b.

The excerpts' ids run in order within each case (`g13a`–`g13e`); an earlier draft named the last two `g13e` and
`g13g`.
