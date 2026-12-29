/**
 * WHAT THE DATABASE MAY HOLD, WHAT THIS VERSION KNOWS, WHAT IT ASKS ABOUT (12.2, D73). The three lists are kept apart
 * for the element kinds, the map kinds and the export kinds alike: a value reaches the database in the release BEFORE
 * the one that writes it, so every release must read a value it has no template, drawing or builder for.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BibleElementKind, ExportKind, StoryMapKind } from '@prisma/client';
import { InterviewStartInput } from '@/app-layer/schemas/interview';
import { ElementCreateInput } from '@/app-layer/schemas/bible';
import { ExportRequestSchema } from '@/lib/export/options';
import {
    BOOK_KINDS,
    GAME_KINDS,
    INTERVIEWABLE_GAME_KINDS,
    INTERVIEWABLE_KINDS,
    interviewableKindsFor,
    isInterviewableKind,
    isShippedKind,
    kindRank,
    SHIPPED_GAME_KINDS,
    SHIPPED_KINDS,
    STORED_KINDS,
    UNKNOWN_KINDS,
} from '@/lib/bible/kinds';
import { getFieldDef, getRelationType, getTemplate, templateOrNull } from '@/lib/bible/templates';
import { unknownKindsLine } from '@/lib/bible/unknown-kinds';
import { SHIPPED_MAP_KINDS, STORED_MAP_KINDS } from '@/lib/canvas/map-kinds';
import { SHIPPED_EXPORT_KINDS, STORED_EXPORT_KINDS } from '@/lib/export/options';
import { getPacks } from '@/lib/interview/packs';
import { kindLabels, fieldLabelsFor, UNKNOWN_KIND_LABEL } from '@/lib/interview/page-model';

const isSubsequence = (part: readonly string[], whole: readonly string[]) => part.join() === whole.filter((x) => part.includes(x)).join();

describe('the lists', () => {
    it('each stored list is its database enum; each shipped list is part of it, in its order', () => {
        expect(Object.values(BibleElementKind)).toEqual([...STORED_KINDS]);
        expect(Object.values(StoryMapKind)).toEqual([...STORED_MAP_KINDS]);
        // The export kinds are listed in the page's order, not the enum's: nothing sorts by them.
        expect(Object.values(ExportKind).sort()).toEqual([...STORED_EXPORT_KINDS].sort());
        expect([...STORED_KINDS]).toEqual([...GAME_KINDS, ...BOOK_KINDS]);
        expect(isSubsequence(SHIPPED_KINDS, STORED_KINDS)).toBe(true);
        expect(isSubsequence(INTERVIEWABLE_KINDS, SHIPPED_KINDS)).toBe(true);
        expect(isSubsequence(SHIPPED_MAP_KINDS, STORED_MAP_KINDS)).toBe(true);
        expect(SHIPPED_EXPORT_KINDS.filter((k) => !(STORED_EXPORT_KINDS as readonly string[]).includes(k))).toEqual([]);
    });

    it('the unknown kinds are the stored ones with no template, and a game kind is a game’s alone', () => {
        expect([...UNKNOWN_KINDS]).toEqual(STORED_KINDS.filter((k) => templateOrNull(k) === null));
        expect(GAME_KINDS.filter((k) => (BOOK_KINDS as readonly string[]).includes(k))).toEqual([]);
        expect(interviewableKindsFor('BOOK')).toBe(BOOK_KINDS);
        expect(interviewableKindsFor('GAME')).toEqual([...INTERVIEWABLE_GAME_KINDS, ...BOOK_KINDS]);
        expect((INTERVIEWABLE_GAME_KINDS as readonly string[]).filter((k) => !(SHIPPED_GAME_KINDS as readonly string[]).includes(k))).toEqual([]);
        for (const bad of ['', 'level', null, 4]) expect([isShippedKind(bad), isInterviewableKind(bad)]).toEqual([false, false]);
    });

    it('every stored kind has a rank of its own, the enum’s', () => {
        expect(STORED_KINDS.map(kindRank)).toEqual(STORED_KINDS.map((_, i) => i));
    });
});

describe('a kind with no template', () => {
    it('answers nothing where a reader asks, and is named where one insists', () => {
        for (const kind of UNKNOWN_KINDS) {
            expect(getFieldDef(kind, 'purpose')).toBeUndefined();
            expect(getRelationType(kind, 'anything')).toBeUndefined();
            expect(() => getTemplate(kind)).toThrow(kind);
        }
    });

    it('has a label on a page all the same, and no field labels', () => {
        const labels = kindLabels();
        expect(Object.keys(labels)).toEqual([...STORED_KINDS]);
        for (const kind of UNKNOWN_KINDS) expect(labels[kind]).toBe(UNKNOWN_KIND_LABEL);
        for (const kind of SHIPPED_KINDS) expect(labels[kind]).toBe(getTemplate(kind).label);
        expect(Object.keys(fieldLabelsFor(['CHARACTER', ...UNKNOWN_KINDS]))).toEqual(['CHARACTER']);
    });

    it('has no craft pack: the registry holds one for each kind that can be asked about, and no other', () => {
        expect(Object.keys(getPacks().craft)).toEqual([...BOOK_KINDS, ...INTERVIEWABLE_GAME_KINDS]);
    });
});

describe('no request names a value this version does not ship', () => {
    const unshippedExports = STORED_EXPORT_KINDS.filter((k) => !(SHIPPED_EXPORT_KINDS as readonly string[]).includes(k));

    it('an element’s kind, an interview’s kind, an export’s kind', () => {
        expect(UNKNOWN_KINDS.length + unshippedExports.length).toBeGreaterThan(0);
        for (const kind of UNKNOWN_KINDS) {
            expect(ElementCreateInput.safeParse({ kind, name: 'The mill' }).success).toBe(false);
            expect(InterviewStartInput.safeParse({ scope: 'KIND', kind }).success).toBe(false);
        }
        for (const kind of unshippedExports) expect(ExportRequestSchema.safeParse({ kind }).success).toBe(false);
        // The same requests with a shipped value are read, so it is the value that was refused.
        expect(ElementCreateInput.safeParse({ kind: 'CHARACTER', name: 'The mill' }).success).toBe(true);
        expect(InterviewStartInput.safeParse({ scope: 'KIND', kind: 'CHARACTER' }).success).toBe(true);
        expect(ExportRequestSchema.safeParse({ kind: 'BIBLE_MARKDOWN' }).success).toBe(true);
    });
});

it('a file written outside a page says what a page says', () => {
    const messages = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'messages/en.json'), 'utf8')) as { common: { unknownKinds: string } };
    expect(unknownKindsLine(3)).toBe(messages.common.unknownKinds.replace('{count}', '3'));
    expect(unknownKindsLine(3)).toBe('Entries of a kind this version does not know: 3');
});
