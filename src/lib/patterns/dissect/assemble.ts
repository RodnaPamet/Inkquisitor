/**
 * A WORK'S UNITS, ASSEMBLED INTO ONE DISSECTION (Phase 8.1; rules 1, 2 and 6, D53, D54, hazard 12). Pure: no model, no
 * pricing, nothing from the app layer. The units' results become 8.0's `WorkDissection` (the engine's input shape,
 * `../input-shape.ts`) and a CANDIDATE file beside it that holds what a person reviews (8.2) or an author decides (8.5b):
 * each entity's name and where it was declared, each item's quote, gloss and place, the unit reports and what was
 * dropped. Nothing is decided here: the candidate only proposes (rule 1).
 *
 *   1. UNITS: each dissected unit as `{ key, state }`, in the work's own order. A unit no call reached is not listed,
 *      so the input shape reads it as CUT and an absence there is UNKNOWN, never NOT_FOUND (hazard 12).
 *   2. ENTITIES: every registry entity, by key and kind; the candidate adds its name, origin, resolution and where it
 *      was first declared.
 *   3. OCCURRENCES: keyed `<unit>:o<n>` in the unit's order, placed at the line, paragraph or character their quote
 *      starts at (`at`), with each slot bound to its registry key.
 *   4. TIES: one a code and pair of ends across the whole work (TIE_REPEATED; either order for a symmetric tie); a tie
 *      whose two ends resolved to one entity is dropped (TIE_SELF); `at` is the occurrence's key.
 *   5. FRAMES, STITCHED across pieces and units: frames are taken in the work's order of the place each starts at; one
 *      that opens and closes in its piece stands alone; one that goes on past its piece is held open; one that began
 *      before its piece closes the most recently opened frame of the same teller (the listeners joined), and every
 *      frame opened after that one is dropped (FRAME_NOT_CLOSED); one that finds none is dropped (FRAME_NOT_OPENED);
 *      a frame still open at the end is dropped (FRAME_NOT_CLOSED). A frame opens at the place of its opening quote's
 *      first character and closes at its closing quote's last, and is keyed `<opening unit>:f<n>`. This is how the
 *      Odyssey's long telling, Books IX to XII, is one frame.
 *   6. STORY ORDER: each pair, by the occurrences' keys.
 *   7. THE SHAPE: the input shape's own check (`workProblems`). Two frames that cross are not nested: the later
 *      starting of the two is dropped (FRAMES_CROSS) and the check is run again. Any other problem is a breach of what
 *      the validator and the replay hold, and the assembly refuses with the problems (`ok: false`).
 *
 * THE CANDIDATE names the prompt it was read with (its id, version and content hash), the evaluation record the
 * deployment mounted it under (`record`: its format and content hash, D54, which 8.2's review checks), and who made it
 * (`generator`: a model run, or the structural dissector of a test or a dry run). 8.2 loads a catalogue candidate only
 * when `catalogueCandidateRefusal` finds nothing: kind `model` AND an Evals run's id, `evals-run:<run id>`; a structural
 * candidate, and a model-kind one of any other id (the loopback stub's `loopback-stub`, a local run), are refused.
 * For an author's own work it holds author text, the names, quotes and glosses: its caller writes it where only the
 * author reads it, and never logs it.
 */
import type { SlotKindRule } from '../slot-kinds';
import { SLOT_KIND_RULE } from '../slot-kinds';
import { tieByCode, type PatternDomain, type RoleKind } from '../vocabulary';
import { workProblems, type DissectedWork, type ShapeProblem, type TellingPlace, type WorkDissection } from '../input-shape';
import { ASSEMBLY_DROPS, type AssemblyDrop, type DissectFlag, type DissectStop } from './bounds';
import type { EntityRegistry } from './identity';
import type { PlacedSpan, UnitReport, UnitResult } from './run';

/** The candidate file's format. */
export const DISSECTION_CANDIDATE_FORMAT = 'inkquisitor-pattern-dissection/1';

/** The evaluation record a dissection was made under (D54): its format and the content hash of the committed record. */
export interface CandidateRecordPin {
    readonly format: string;
    readonly hash: string;
}

/** Who made a candidate: a real model's run (its Evals run id, never a model name), or the structural dissector. */
export interface CandidateGenerator {
    readonly kind: 'model' | 'structural';
    readonly id: string;
}

/** The id of a generator that is an Evals run (D11: a real model's run, named by its run id, never by a model). */
export const EVALS_RUN_GENERATOR_ID = /^evals-run:\d{1,20}$/;

/**
 * Why 8.2 would refuse to load a candidate as a catalogue work's reading, or null: only a model's, made inside an
 * Evals run, is loaded. A structural candidate is NOT_A_MODEL; a model-kind one whose id names no Evals run (the
 * loopback stub's `loopback-stub`, which the offline script must label `model` to read through the deployment's own
 * dissector, or a local run) is NOT_AN_EVALS_RUN.
 */
export function catalogueCandidateRefusal(g: CandidateGenerator): 'NOT_A_MODEL' | 'NOT_AN_EVALS_RUN' | null {
    if (g.kind !== 'model') return 'NOT_A_MODEL';
    return EVALS_RUN_GENERATOR_ID.test(g.id) ? null : 'NOT_AN_EVALS_RUN';
}

/** A span of one unit's text, as the candidate stores it: the unit, the call within it, the offsets and the quote. */
export interface CandidateSpan {
    readonly unit: string;
    readonly call: number;
    readonly start: number;
    readonly end: number;
    readonly quote: string;
}

export interface CandidateEntity {
    readonly key: string;
    readonly kind: RoleKind;
    readonly name: string;
    readonly origin: 'SEEDED' | 'DECLARED';
    readonly resolution: 'RESOLVED' | 'UNRESOLVED';
    readonly collidesWith: readonly string[];
    /** Where a declared entity was first declared; null for a seeded one. */
    readonly declaredAt: CandidateSpan | null;
}

export interface CandidateOccurrence extends CandidateSpan {
    readonly key: string;
    readonly gloss: string;
    /** The places its quote opens and closes at, for a citation (`passageLocator`) or an author's unit and offset. */
    readonly opens: TellingPlace;
    readonly closes: TellingPlace;
    readonly flags: readonly DissectFlag[];
}

export interface CandidateTie extends CandidateSpan {
    readonly key: string;
    readonly flags: readonly DissectFlag[];
}

export interface CandidateFrame {
    readonly key: string;
    readonly opens: CandidateSpan;
    readonly closes: CandidateSpan;
    readonly flags: readonly DissectFlag[];
}

export interface CandidateStoryOrder extends CandidateSpan {
    readonly before: string;
    readonly after: string;
    readonly flags: readonly DissectFlag[];
}

export interface DissectionCandidate {
    readonly format: typeof DISSECTION_CANDIDATE_FORMAT;
    readonly domain: PatternDomain;
    readonly prompt: { readonly id: string; readonly version: string; readonly contentHash: string };
    readonly record: CandidateRecordPin;
    readonly generator: CandidateGenerator;
    readonly slotKindRule: SlotKindRule;
    readonly dissection: WorkDissection;
    readonly entities: readonly CandidateEntity[];
    readonly occurrences: readonly CandidateOccurrence[];
    readonly ties: readonly CandidateTie[];
    readonly frames: readonly CandidateFrame[];
    readonly storyOrder: readonly CandidateStoryOrder[];
    readonly units: readonly UnitReport[];
    readonly dropped: Readonly<Record<AssemblyDrop, number>>;
    readonly stopped: { readonly reason: DissectStop; readonly unit: string } | null;
}

export interface AssembleInput {
    readonly domain: PatternDomain;
    readonly work: DissectedWork;
    readonly workUnits: readonly string[];
    readonly units: readonly UnitResult[];
    /** The registry after the last unit. */
    readonly registry: EntityRegistry;
    readonly stopped: { readonly reason: DissectStop; readonly unit: string } | null;
    readonly prompt: DissectionCandidate['prompt'];
    readonly record: CandidateRecordPin;
    readonly generator: CandidateGenerator;
}

export type AssembleResult = { readonly ok: true; readonly candidate: DissectionCandidate } | { readonly ok: false; readonly problems: readonly ShapeProblem[] };

const span = (unit: string, call: number, s: PlacedSpan): CandidateSpan => ({ unit, call, start: s.start, end: s.end, quote: s.quote });

/** One frame event of a unit, with the place it is ordered by. */
interface FrameEvent {
    readonly unit: string;
    readonly unitOrder: number;
    readonly at: number;
    readonly frame: UnitResult['items']['frames'][number];
}

interface StitchedFrame {
    readonly openUnit: string;
    readonly openUnitOrder: number;
    readonly openCall: number;
    readonly opens: PlacedSpan;
    readonly closeUnit: string;
    readonly closeCall: number;
    readonly closes: PlacedSpan;
    readonly teller: string;
    readonly listeners: readonly string[];
    readonly flags: readonly DissectFlag[];
}

const unionFlags = (a: readonly DissectFlag[], b: readonly DissectFlag[]): readonly DissectFlag[] => [...new Set([...a, ...b])];
const unionList = (a: readonly string[], b: readonly string[]): readonly string[] => [...new Set([...a, ...b])];

/** The frames of every unit, stitched (the header's step 5), with what was dropped. */
function stitchFrames(events: readonly FrameEvent[], dropped: Record<AssemblyDrop, number>): StitchedFrame[] {
    const sorted = [...events].sort((x, y) => x.unitOrder - y.unitOrder || x.at - y.at || x.frame.call - y.frame.call);
    const open: { readonly event: FrameEvent; readonly opens: PlacedSpan }[] = [];
    const out: StitchedFrame[] = [];
    for (const ev of sorted) {
        const f = ev.frame;
        if (f.opens !== null && f.closes !== null) {
            out.push({ openUnit: ev.unit, openUnitOrder: ev.unitOrder, openCall: f.call, opens: f.opens, closeUnit: ev.unit, closeCall: f.call, closes: f.closes, teller: f.teller, listeners: f.listeners, flags: f.flags });
        } else if (f.opens !== null) {
            open.push({ event: ev, opens: f.opens });
        } else if (f.closes !== null) {
            let i = open.length - 1;
            while (i >= 0 && open[i].event.frame.teller !== f.teller) i--;
            if (i < 0) {
                dropped.FRAME_NOT_OPENED += 1;
                continue;
            }
            const o = open[i];
            dropped.FRAME_NOT_CLOSED += open.length - 1 - i;
            open.length = i;
            out.push({
                openUnit: o.event.unit,
                openUnitOrder: o.event.unitOrder,
                openCall: o.event.frame.call,
                opens: o.opens,
                closeUnit: ev.unit,
                closeCall: f.call,
                closes: f.closes,
                teller: f.teller,
                listeners: unionList(o.event.frame.listeners, f.listeners),
                flags: unionFlags(o.event.frame.flags, f.flags),
            });
        }
    }
    dropped.FRAME_NOT_CLOSED += open.length;
    return out.sort((x, y) => x.openUnitOrder - y.openUnitOrder || x.opens.start - y.opens.start || x.openCall - y.openCall);
}

/** Units, assembled into the work's dissection and its candidate (the header's steps). */
export function assembleWork(input: AssembleInput): AssembleResult {
    const order = new Map(input.workUnits.map((u, i) => [u, i] as const));
    const units = [...input.units].sort((a, b) => (order.get(a.unit) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.unit) ?? Number.MAX_SAFE_INTEGER) || a.index - b.index);
    const dropped = Object.fromEntries(ASSEMBLY_DROPS.map((d) => [d, 0])) as Record<AssemblyDrop, number>;

    // Entities, with where each was first declared.
    const declaredAt = new Map<string, CandidateSpan>();
    for (const u of units) for (const d of u.items.entitiesDeclared) if (!declaredAt.has(d.key)) declaredAt.set(d.key, span(u.unit, d.call, d.at));
    const entities: CandidateEntity[] = input.registry.entities.map((e) => ({
        key: e.key,
        kind: e.kind,
        name: e.name,
        origin: e.origin,
        resolution: e.unresolved === null ? 'RESOLVED' : 'UNRESOLVED',
        collidesWith: e.unresolved === null ? [] : [...e.unresolved.collidesWith],
        declaredAt: declaredAt.get(e.key) ?? null,
    }));

    // Occurrences, keyed per unit; each call's O tag mapped to its key.
    const occurrences: CandidateOccurrence[] = [];
    const occurrenceRows: WorkDissection['occurrences'][number][] = [];
    const occOf = new Map<string, Map<string, string>>();
    for (const u of units) {
        const keys = new Map<string, string>();
        occOf.set(u.unit, keys);
        u.items.occurrences.forEach((o, i) => {
            const key = `${u.unit}:o${i + 1}`;
            const opens: TellingPlace = { unit: u.unit, offset: o.at.opens };
            keys.set(`${o.call}:${o.tag}`, key);
            occurrences.push({ ...span(u.unit, o.call, o.at), key, gloss: o.gloss, opens, closes: { unit: u.unit, offset: o.at.closes }, flags: o.flags });
            occurrenceRows.push({ key, move: o.move, at: opens, args: { ...o.args } });
        });
    }

    // Ties, one a code and pair of ends across the work.
    const ties: CandidateTie[] = [];
    const tieRows: WorkDissection['ties'][number][] = [];
    const seenTies = new Set<string>();
    for (const u of units) {
        let n = 0;
        for (const t of u.items.ties) {
            if (t.a === t.b) {
                dropped.TIE_SELF += 1;
                continue;
            }
            const ends = tieByCode(t.tie).symmetric ? [t.a, t.b].sort() : [t.a, t.b];
            const id = `${t.tie}|${ends.join('|')}`;
            if (seenTies.has(id)) {
                dropped.TIE_REPEATED += 1;
                continue;
            }
            seenTies.add(id);
            n += 1;
            const key = `${u.unit}:t${n}`;
            const at = t.at === null ? undefined : occOf.get(u.unit)?.get(t.at);
            tieRows.push({ key, tie: t.tie, a: t.a, b: t.b, ...(at === undefined ? {} : { at }) });
            ties.push({ ...span(u.unit, t.call, t.span), key, flags: t.flags });
        }
    }

    // Frames, stitched.
    const events: FrameEvent[] = [];
    for (const u of units) {
        const unitOrder = order.get(u.unit) ?? Number.MAX_SAFE_INTEGER;
        for (const f of u.items.frames) events.push({ unit: u.unit, unitOrder, at: (f.opens ?? f.closes)!.start, frame: f });
    }
    let stitched = stitchFrames(events, dropped);

    // Story order.
    const storyRows: WorkDissection['storyOrder'][number][] = [];
    const storyOrder: CandidateStoryOrder[] = [];
    for (const u of units) {
        const keys = occOf.get(u.unit)!;
        for (const p of u.items.storyOrder) {
            const before = keys.get(p.before);
            const after = keys.get(p.after);
            if (before === undefined || after === undefined) continue; // the validator keeps only pairs of kept occurrences
            storyRows.push({ before, after });
            storyOrder.push({ ...span(u.unit, p.call, p.span), before, after, flags: p.flags });
        }
    }

    const build = (frames: readonly StitchedFrame[]): { dissection: WorkDissection; frameKeys: string[] } => {
        const perUnit = new Map<string, number>();
        const frameKeys = frames.map((f) => {
            const n = (perUnit.get(f.openUnit) ?? 0) + 1;
            perUnit.set(f.openUnit, n);
            return `${f.openUnit}:f${n}`;
        });
        const dissection: WorkDissection = {
            work: input.work,
            workUnits: [...input.workUnits],
            units: units.map((u) => ({ key: u.unit, state: u.report.state })),
            entities: input.registry.entities.map((e) => ({ key: e.key, kind: e.kind })),
            occurrences: occurrenceRows,
            ties: tieRows,
            frames: frames.map((f, i) => ({ key: frameKeys[i], teller: f.teller, listeners: [...f.listeners], opens: { unit: f.openUnit, offset: f.opens.opens }, closes: { unit: f.closeUnit, offset: f.closes.closes } })),
            storyOrder: storyRows,
        };
        return { dissection, frameKeys };
    };

    // The shape: crossing frames dropped, the later starting of each pair, until none crosses; anything else refuses.
    let built = build(stitched);
    for (;;) {
        const problems = workProblems(built.dissection);
        if (problems.length === 0) break;
        const crossing = new Set<number>();
        const others: ShapeProblem[] = [];
        for (const p of problems) {
            const m = /^frames\[(\d+)\]$/.exec(p.path);
            if (p.code === 'FRAMES_CROSS' && m !== null) crossing.add(Number(m[1]));
            else others.push(p);
        }
        if (others.length > 0 || crossing.size === 0) return { ok: false, problems: others.length > 0 ? others : problems };
        dropped.FRAMES_CROSS += crossing.size;
        stitched = stitched.filter((_, i) => !crossing.has(i));
        built = build(stitched);
    }

    const frames: CandidateFrame[] = stitched.map((f, i) => ({ key: built.frameKeys[i], opens: span(f.openUnit, f.openCall, f.opens), closes: span(f.closeUnit, f.closeCall, f.closes), flags: f.flags }));
    return {
        ok: true,
        candidate: {
            format: DISSECTION_CANDIDATE_FORMAT,
            domain: input.domain,
            prompt: input.prompt,
            record: input.record,
            generator: input.generator,
            slotKindRule: SLOT_KIND_RULE,
            dissection: built.dissection,
            entities,
            occurrences,
            ties,
            frames,
            storyOrder,
            units: units.map((u) => u.report),
            dropped,
            stopped: input.stopped,
        },
    };
}
