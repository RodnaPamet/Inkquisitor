/**
 * A GAME'S INK SOURCE (12.9, D75): `.ink` files a writer opens in an ink editor, never compiled JSON. Pure: no clock, no
 * database, no random source; the same recorded game gives the same files, byte for byte.
 *
 *   main.ink             a comment, then one INCLUDE a file below
 *   quests/<slug>.ink    the encounters that serve the quest
 *   encounters.ink       the encounters that serve none
 *
 * ONE KNOT AN ENCOUNTER, named `k_<element id>` and tagged `# ink_id:<element id>`: the id never changes, so renaming an
 * encounter or a quest (whose slug is only its file's name) moves no knot. An encounter that serves several quests is in
 * the file of the one with the smallest id. Knots stand in id order.
 *
 * THE WORDS ARE THE AUTHOR'S (D75). A knot's lines are the paragraphs of the scenes linked to a beat the encounter
 * `plays`, in script order, one line a paragraph (a paragraph that holds a line break is as many lines). A paragraph that
 * begins with a character's exact name and a colon is that character's line: it is tagged `# speaker:<element id>` and the
 * name stays in it. A name two characters share names nobody. So is a paragraph that opens with a MENTION of a character
 * and a colon (`@Mara: …`; owner, 2026-12-30), by the mention's id, whatever name it shows; the `@Mara` stays in the line
 * as the name does. The encounter's `choices` are the choices, in the author's words. NOTHING IS FILLED IN: what follows
 * a choice is a named blank, and an encounter with no script opens with one (`wording.ts`). The source says how many
 * blanks it holds.
 *
 * A comment above a knot or at the top of a quest's file holds the entry's name, so a person can find their way; a comment
 * is never played. A choice that is not one line of text cannot be written without changing it: `InkLineUnsafe`.
 *
 * `knots` is what `check.ts` plays the compiled story against: for each knot the lines, tags, choices and blanks that
 * must come out.
 */
import { writeZip } from '@/lib/archive/zip';
import { SLUG_MAX, SLUG_PATTERN } from '@/lib/bible/slug';
import type { GameSnapshotEntry } from '../snapshot';
import { asInkPrints, escapeInkChoice, escapeInkLine, inkLines, isOneInkLine } from './escape';
import type { GameScript } from './script';
import { isWindowsReservedFileName } from './windows-names';
import { INK_BLANK_OPENING, inkBlankAfterChoice, inkHeader } from './wording';

export const INK_MAIN_FILE = 'main.ink';
export const INK_LOOSE_FILE = 'encounters.ink';

/** A choice of this encounter cannot be one ink line (it holds a line break, or nothing to print). */
export class InkLineUnsafe extends Error {
    constructor(
        readonly encounterId: string,
        /** Which choice, from 1. */
        readonly choice: number,
    ) {
        super('A choice cannot be written as one line of ink.');
        this.name = 'InkLineUnsafe';
    }
}

/** One line a played knot must give: its text as ink prints it, and its tags. */
export interface InkLine {
    readonly text: string;
    readonly tags: readonly string[];
}

/** What playing one knot must give. */
export interface InkKnot {
    /** The encounter's id. The knot is `k_<id>`. */
    readonly id: string;
    readonly file: string;
    readonly lines: readonly InkLine[];
    readonly choices: readonly string[];
    /** What follows each choice, in the choices' order. */
    readonly after: readonly string[];
}

export interface InkSource {
    /** Every file, by its name, in name order. */
    readonly files: ReadonlyMap<string, string>;
    readonly knots: readonly InkKnot[];
    /** How many blanks are left to be written. */
    readonly blanks: number;
    /**
     * The quests, by id in id order, whose file has a name Windows keeps for a device (`quests/con.ink`): the file is
     * written all the same, and the Exports page names the quest (owner, 2026-12-30).
     */
    readonly windowsReservedQuestIds: readonly string[];
    /**
     * Beside each of those ids, in the same order, the name its file holds (`con` for `quests/con.ink`): one of Windows'
     * device names in lower case, a code of a closed list. The page names THE FILE THIS EXPORT HOLDS from it, never from the
     * quest's address as it stands later, which may have moved to another such name.
     */
    readonly windowsReservedNames: readonly string[];
}

const ID = /^[a-z0-9]{8,40}$/;

export function knotName(encounterId: string): string {
    return `k_${encounterId}`;
}

export function questFile(slug: string): string {
    return `quests/${slug}.ink`;
}

/** A name as a comment line, or nothing when it could not be one line. */
function nameComment(name: string): string[] {
    return /[\r\n\u0085\u2028\u2029]/.test(name) || name.trim() === '' ? [] : [`// ${name}`];
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The source of a recorded game and its script. */
export function writeInkSource(script: GameScript): InkSource {
    const { entries, links } = script.game;
    const kindOf = new Map(entries.map((e) => [e.id, e.kind] as const));
    const encounters = entries.filter((e) => e.kind === 'ENCOUNTER').sort(byId);
    const quests = new Map(entries.filter((e) => e.kind === 'QUEST').map((q) => [q.id, q] as const));
    for (const e of [...encounters, ...quests.values()]) if (!ID.test(e.id)) throw new Error('an entry id that is no identifier');
    for (const q of quests.values()) if (!SLUG_PATTERN.test(q.slug) || q.slug.length > SLUG_MAX) throw new Error('a quest slug that is no file name');

    // A character by its exact name; a name two of them share is nobody's.
    const characters = entries.filter((e) => e.kind === 'CHARACTER');
    const characterIds = new Set(characters.map((c) => c.id));
    const speakers = new Map<string, string | null>();
    for (const c of characters) speakers.set(c.name, speakers.has(c.name) ? null : c.id);
    const names = [...speakers.keys()].filter((n) => n !== '').sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
    // A paragraph that opens with a mention and a colon is decided by the mention's id alone: a character of this game is
    // the speaker, anything else (another kind, an entry no longer in the game) is nobody, and its words are never read
    // for a name. Any other paragraph by the exact name.
    const speakerOf = (paragraph: string, openingMention: string | null | undefined): string | null => {
        if (typeof openingMention === 'string') return characterIds.has(openingMention) ? openingMention : null;
        const name = names.find((n) => paragraph.startsWith(`${n}:`));
        return name === undefined ? null : (speakers.get(name) ?? null);
    };

    const beatsOf = new Map<string, Set<string>>();
    const questOf = new Map<string, string>();
    for (const link of links) {
        if (kindOf.get(link.fromId) !== 'ENCOUNTER') continue;
        if (link.type === 'plays' && kindOf.get(link.toId) === 'PLOT_BEAT') beatsOf.set(link.fromId, (beatsOf.get(link.fromId) ?? new Set()).add(link.toId));
        if (link.type === 'serves' && quests.has(link.toId) && (questOf.get(link.fromId) ?? '\uffff') > link.toId) questOf.set(link.fromId, link.toId);
    }

    const knots: InkKnot[] = [];
    const bodies = new Map<string, string[]>();
    let blanks = 0;
    for (const encounter of encounters) {
        const quest = quests.get(questOf.get(encounter.id) ?? '');
        const file = quest ? questFile(quest.slug) : INK_LOOSE_FILE;
        const beats = beatsOf.get(encounter.id) ?? new Set<string>();
        const source: string[] = [...nameComment(encounter.name), `=== ${knotName(encounter.id)} ===`, `# ink_id:${encounter.id}`];
        const lines: Array<{ text: string; tags: string[] }> = [];
        for (const scene of script.scenes) {
            if (!scene.beatIds.some((b) => beats.has(b))) continue;
            for (const [i, paragraph] of scene.paragraphs.entries()) {
                const speaker = speakerOf(paragraph, scene.openingMentions?.[i]);
                for (const line of inkLines(paragraph)) {
                    source.push(speaker === null ? escapeInkLine(line) : `${escapeInkLine(line)} # speaker:${speaker}`);
                    lines.push({ text: line, tags: speaker === null ? [] : [`speaker:${speaker}`] });
                }
            }
        }
        if (lines.length === 0) {
            source.push(INK_BLANK_OPENING);
            lines.push({ text: INK_BLANK_OPENING, tags: [] });
            blanks += 1;
        }
        // The knot's own tag comes out with its first line.
        lines[0]!.tags.unshift(`ink_id:${encounter.id}`);

        const choices = choicesOf(encounter);
        const after: string[] = [];
        choices.forEach((choice, i) => {
            if (!isOneInkLine(choice)) throw new InkLineUnsafe(encounter.id, i + 1);
            const blank = inkBlankAfterChoice(i + 1);
            source.push(`* [${escapeInkChoice(asInkPrints(choice))}]`, `    ${blank}`, '    -> DONE');
            after.push(blank);
        });
        blanks += choices.length;
        source.push('-> DONE');

        knots.push({ id: encounter.id, file, lines, choices: choices.map(asInkPrints), after });
        const body = bodies.get(file) ?? (quest ? [...nameComment(quest.name)] : []);
        if (body.length > 0) body.push('');
        body.push(...source);
        bodies.set(file, body);
    }

    const included = [...bodies.keys()].sort();
    const reserved = [...quests.values()].filter((q) => bodies.has(questFile(q.slug)) && isWindowsReservedFileName(`${q.slug}.ink`)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const windowsReservedQuestIds = reserved.map((q) => q.id);
    const windowsReservedNames = reserved.map((q) => q.slug);
    const files = new Map<string, string>();
    const main = [`// ${inkHeader(blanks)}`, ...included.map((file) => `INCLUDE ${file}`)];
    for (const [name, lines] of [[INK_MAIN_FILE, main] as const, ...included.map((file) => [file, bodies.get(file)!] as const)].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        files.set(name, `${lines.join('\n')}\n`);
    }
    return { files, knots, blanks, windowsReservedQuestIds, windowsReservedNames };
}

/** The encounter's choices as the author wrote them; none when the field is empty. */
function choicesOf(encounter: GameSnapshotEntry): string[] {
    const held = encounter.fields.choices;
    return Array.isArray(held) ? held.filter((c): c is string => typeof c === 'string') : [];
}

/** The files as one archive: the same source, the same bytes. */
export function inkZip(source: InkSource): Uint8Array {
    return writeZip(source.files);
}
