/**
 * The story canvas's bounds (Phase 3.1), shared by the save schema, the
 * server's checks and the editor that warns before them. Client-safe.
 *
 * Exported rather than written into each `.max()`: a client that copies a
 * limit drifts permissive, and the author meets the ceiling as a refusal
 * after the work is done.
 */

/** Nodes a map holds at most (3.H holds 500 nodes interactive). */
export const MAX_MAP_NODES = 500;
/** Edges a map holds at most (3.H: 1,500). */
export const MAX_MAP_EDGES = 1500;

/** "Add everything one step away" (12.6): the entries one press adds at most, the whole number said first. */
export const MAP_NEIGHBOURS_MAX = 50;
/** The relations read with them: far more than two kinds can hold between fifty pairs, so none is left undrawn. */
export const MAP_NEIGHBOUR_RELATIONS_MAX = MAP_NEIGHBOURS_MAX * 20;

/**
 * The freeform layer (sticky notes, drawings, loose text), as serialised
 * JSON. It is copied whole into a snapshot on every save, so its size is
 * write amplification on an autosave debounce, not one big row; dense
 * freehand needs room, hence well above a single record's size.
 */
export const FREEFORM_MAX_BYTES = 512 * 1024;
/** Records the freeform layer holds at most. */
export const FREEFORM_MAX_RECORDS = 2000;
/** How deep a freeform record may nest (a rich-text document is a few levels). */
export const FREEFORM_MAX_DEPTH = 24;
/**
 * The sanitiser's work on one layer, bounded BEFORE it is done (audit A-114, and its second round). The byte bound is
 * measured on what would be stored, after every string leaf has been sanitised, and a sanitise is up to
 * `PLAIN_TEXT_PASSES_MAX` full HTML parses (`sanitizePlainText` peels one layer of encoding a pass), so a 2 MiB body of
 * 500,000 `&` leaves cost 13 s of CPU before it was refused, and 5,000 leaves encoded nine layers deep (a ~200 KB body)
 * about 2 s, inside a budget that counted strings. So the budget counts PARSE WORK, in characters' worth of parsing:
 * each leaf the sanitiser may parse is charged, before it is parsed, for as many passes as it may take (two when it
 * leaves the value as it is, `PLAIN_TEXT_PASSES_MAX` otherwise: `plainTextPassLeavesUnchanged`), each pass its
 * fixed cost (`FREEFORM_PARSE_FIXED_UNITS`), its length, and for a leaf that may form markup its nesting (htmlparser2 is
 * quadratic in depth: `FREEFORM_NESTING_UNITS_DIVISOR`). Past `FREEFORM_MAX_SANITISE_WORK` the layer is refused
 * unparsed. The figures were measured on a loaded 4-core machine: a parse costs about 18 µs before its first character
 * and about 10 µs a KiB, so a unit is about 9 ns and the budget about 0.15 s; the costliest layers it admits (2,665 `&`
 * leaves, 473 leaves nine layers deep, leaves nested a thousand tags deep) took 0.13 to 0.27 s there, the higher figure
 * in a process not yet warm. A pass is also charged for what it WRITES (its third round): each `>`, `<` and `&` is
 * written back as an entity and decoded again, `FREEFORM_ESCAPE_UNITS` more (once for each kind a value parsed twice
 * holds). Measured again on a 4-core machine with those charges (2026-12-22, warm,
 * the median of seven, the slowest in brackets): 2,658 `&` leaves 66 ms (173), 470 leaves nine layers deep 91 ms
 * (174), eleven leaves of 20,000 `&>` 93 ms (129), and the costliest it admits, four leaves nine layers deep each
 * followed by 40,000 `>`, 125 ms (159). Charged by what it read alone, the thirteen of those the character bound admits
 * all ran, 307 ms there (310 to 445 ms under the review's load); and the thirteen `&>` leaves it admits, charged one
 * rewrite a pass, were stored at 114 to 120 ms under that load, twice the cost a unit of any other layer. The canvas
 * never writes markup (its rich text is a document of text nodes), and a leaf of its text with an `&` or a `<` in it
 * (`R&D`, `I <3 it`) is charged two passes, so a real layer is far inside it: 1,000 such notes (437 KB of tldraw's own
 * records, near the byte bound) are stored in 44 ms (the final review's exports-1: charged every pass, the layer was
 * refused from its 480th). The costliest two-pass layers it admits (2,658 `&` leaves, four of 13,333 `&<>`, five of
 * 20,000 `<3` and a `>`, eleven of 20,000 `&>`) took 58 to 91 ms, 119 at the slowest (2026-12-23, median of seven).
 */
/** Parses `sanitizePlainText` makes of one value at most: two to its fixed point, eight more layers, the fallback's one. */
export const PLAIN_TEXT_PASSES_MAX = 11;
/** One parse's cost before its first character, in characters' worth of parsing (about 18 µs, measured). */
export const FREEFORM_PARSE_FIXED_UNITS = 3_000;
/**
 * Nested markup's cost in one parse, in characters' worth: the square of its depth over this. A leaf's depth is at most
 * its count of `<` and `&` (each `<` a parse reads was written, or decoded from an entity, and decoding never adds one).
 * Measured: 25,000 deep took 268 ms in one parse, about 0.43 ns a depth squared, charged at 16 a unit.
 */
export const FREEFORM_NESTING_UNITS_DIVISOR = 16;
/**
 * What one `>`, `<` or `&` of a leaf costs a pass beyond its own character, in characters' worth (audit A-114, third
 * round): the sanitiser writes it back as an entity (`&gt;`, three characters more) and the pass's closing and its
 * eight-pattern decode walk the written string again. Measured: a `>` costs about 7.4 times a plain character a pass
 * (54 ns against 7.3 ns, at 10,000, 40,000 and 160,000 of them), charged at 8 units more. Charged by the bytes read
 * alone, a layer of leaves nine layers deep and mostly `>` cost four to five times its charge.
 *
 * In a value parsed twice (one pass leaves it as it is, `plainTextPassLeavesUnchanged`), each `>`, `<` and `&` is
 * charged `FREEFORM_ESCAPE_UNITS` once for each of the three kinds the value holds: each kind written back is its own
 * rewrite of the value and its own decode, and the two interleaved (`&>&>`…) cost about 1.6 times either alone a pass
 * (measured 2026-12-22, best of fifteen: 40,000 of them 6.3 ms a value against 3.7 to 4.0 ms for 40,000 `&` or 40,000
 * `>`), so charged once they were the costliest units the budget admitted, about twice the others; all three
 * interleaved (`&<>`…) cost about 2.4 times `&` alone (2026-12-23, median of eleven: 33.7 ms against 9.9 ms on a
 * slower 4-core machine), charged three times. In a value that may take every pass, each `&` and `<` is charged its
 * nesting as well (the square of their count), so few of them are ever admitted beside its `>`, and the plain rate
 * holds.
 */
export const FREEFORM_ESCAPE_UNITS = 8;
/**
 * What a `<` with a `>` after it costs a pass beyond its escape in a value parsed twice, in characters' worth (the final
 * review's exports-1): it reaches the parser as a `<` (one with no `>` after it is handed over as `&lt;`), which ends
 * the text there and starts another, so 20,000 of them (`<3` repeated, one `>` at the end) cost about 30 ms a value
 * against 9.9 ms for 40,000 `&` (2026-12-23, median of eleven). Charged at 56 more, the costliest two-pass layers the
 * budget admits cost no more a unit than a layer of `&`.
 */
export const FREEFORM_PARSER_TEXT_LT_UNITS = 56;
/** The sanitiser's work on one layer at most, in characters' worth of parsing: about 0.15 s (see above). */
export const FREEFORM_MAX_SANITISE_WORK = 16_000_000;
/** Characters (UTF-16 units) handed to the sanitiser across one layer: the stored bound, which every stored layer's strings fit. */
export const FREEFORM_MAX_SANITISED_CHARS = FREEFORM_MAX_BYTES;

/** Page-unit bounds a node's position and size keep (the migration's CHECK repeats them). */
export const COORDINATE_BOUND = 10_000_000;
export const NODE_MIN_SIZE = 8;
export const NODE_MAX_SIZE = 100_000;

/** A freshly added node's size. */
export const NODE_DEFAULT_W = 220;
export const NODE_DEFAULT_H = 88;

/** A lane key: an opaque key, never text (the migration's CHECK repeats it). */
export const LANE_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Snapshots one page of the history holds, newest first (3.H). The history is
 * read a page at a time (`before`, a version): every version stays reachable
 * however many saves a map has, and no read grows with them.
 */
export const SNAPSHOT_PAGE_SIZE = 50;

/**
 * The plot board's scene cards (Phase 5.1, D33 addendum item B): the scenes a
 * beat links are drawn as read-only cards on the board itself, at most this
 * many a beat, the rest counted ("+N more", which opens the beat). Display
 * data beside the rows, never a row or a store record.
 */
export const BOARD_SCENES_PER_BEAT = 2;
/** Beat-to-scene links the board reads at most (every beat's count is exact whatever this cuts). */
export const BOARD_SCENE_LINKS_READ_MAX = 2_000;
