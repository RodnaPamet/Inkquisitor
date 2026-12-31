/**
 * A game's ink source (12.9, D75), as the writer makes it: its files, its knots, whose words they are and how many blanks.
 * Every source made here is also compiled and played (`checkInkSource`), so what the tests read is what a player gets.
 */
import { checkInkSource } from '@/lib/game/ink/check-thread';
import { inkCheckInput } from '@/lib/game/ink/check';
import type { GameScript } from '@/lib/game/ink/script';
import { INK_BLANK_OPENING, inkBlankAfterChoice, inkHeader } from '@/lib/game/ink/wording';
import { InkLineUnsafe, inkZip, knotName, questFile, writeInkSource } from '@/lib/game/ink/write';
import { readZip } from '@/lib/archive/zip';
import { entry, link } from '../../../helpers/game-spec';
import { inkFixtureScript, readInkFixture } from '../../../helpers/game-ink';
import { scriptScene } from '@/lib/game/ink/paragraphs';
import { storableSceneHtml } from '@/lib/manuscript/scene-html';

const ENC = 'ckenc00000000000000000001';
const QUEST = 'ckqst00000000000000000001';
const BEAT = 'ckbeat0000000000000000001';
const MARA = 'ckchr00000000000000000001';

function script(over: { choices?: string[]; paragraphs?: string[]; questSlug?: string; questName?: string; encounterName?: string } = {}): GameScript {
    return {
        v: 1,
        game: {
            v: 1,
            bookId: 'ckbook0000000000000000001',
            title: 'A game',
            entries: [
                entry({ id: MARA, kind: 'CHARACTER', name: 'Mara' }),
                entry({ id: BEAT, kind: 'PLOT_BEAT', name: 'A beat' }),
                entry({ id: ENC, kind: 'ENCOUNTER', name: over.encounterName ?? 'The gate', fields: over.choices ? { choices: over.choices } : {} }),
                entry({ id: QUEST, kind: 'QUEST', slug: over.questSlug ?? 'the-gate', name: over.questName ?? 'The Gate' }),
            ],
            links: [link({ id: 'cklnk00000000000000000001', type: 'serves', fromId: ENC, toId: QUEST }), link({ id: 'cklnk00000000000000000002', type: 'plays', fromId: ENC, toId: BEAT })],
            unknown: 0,
        },
        scenes: over.paragraphs ? [{ id: 'ckscn00000000000000000001', beatIds: [BEAT], paragraphs: over.paragraphs }] : [],
    };
}

const plays = (s: GameScript) => checkInkSource(inkCheckInput(writeInkSource(s)));

describe('an encounter with three choices and no script', () => {
    const source = writeInkSource(inkFixtureScript(readInkFixture('three-choices-no-script')));

    it('gives the author’s three choices, four named blanks and no other words', () => {
        expect(source.knots).toHaveLength(1);
        const [knot] = source.knots;
        expect(knot.lines.map((l) => l.text)).toEqual([INK_BLANK_OPENING]);
        expect(knot.choices).toEqual(['Pay the ferryman', 'Swim for the far bank', 'Wait for the tide to turn']);
        expect(knot.after).toEqual([1, 2, 3].map(inkBlankAfterChoice));
        expect(source.blanks).toBe(4);
        expect(checkInkSource(inkCheckInput(source))).toMatchObject({ ok: true, knots: 1 });
        // Every line of the source that is played is a blank or a choice: nothing was written for the author.
        const playedLines = [...source.files.values()].flatMap((text) => text.split('\n')).filter((l) => l !== '' && !l.startsWith('//') && !l.startsWith('INCLUDE ') && !l.startsWith('=== ') && !l.startsWith('# ') && l.trim() !== '-> DONE');
        expect(playedLines.map((l) => l.trim())).toEqual(['[to be written: what happens]', '* [Pay the ferryman]', '[to be written: after choice 1]', '* [Swim for the far bank]', '[to be written: after choice 2]', '* [Wait for the tide to turn]', '[to be written: after choice 3]']);
    });

    it('says how many blanks it holds, in main.ink', () => {
        expect(source.files.get('main.ink')!.split('\n')[0]).toBe(`// ${inkHeader(4)}`);
        expect(inkHeader(4)).toContain('4');
    });
});

describe('the files', () => {
    it('main.ink includes one file a quest that has an encounter, and encounters.ink for those that serve none', () => {
        const source = writeInkSource(inkFixtureScript(readInkFixture('quests-and-loose')));
        expect([...source.files.keys()]).toEqual(['encounters.ink', 'main.ink', 'quests/the-north-bridge.ink', 'quests/the-rope-bridge.ink']);
        expect(source.files.get('main.ink')!.split('\n').filter((l) => l.startsWith('INCLUDE '))).toEqual(['INCLUDE encounters.ink', 'INCLUDE quests/the-north-bridge.ink', 'INCLUDE quests/the-rope-bridge.ink']);
        expect(source.knots.map((k) => k.file)).toEqual(['quests/the-north-bridge.ink', 'quests/the-rope-bridge.ink', 'encounters.ink']);
    });

    it('an encounter that serves two quests is in the file of the one with the smaller id, once', () => {
        const source = writeInkSource(inkFixtureScript(readInkFixture('one-encounter-two-quests')));
        expect([...source.files.keys()]).toEqual(['main.ink', 'quests/zz-the-earlier-quest.ink']);
        expect(source.knots).toHaveLength(1);
    });

    it('changing a quest’s slug changes a file name and no knot name', () => {
        const before = writeInkSource(script({ choices: ['Knock'] }));
        const after = writeInkSource(script({ choices: ['Knock'], questSlug: 'the-postern' }));
        expect([...before.files.keys()]).toEqual(['main.ink', questFile('the-gate')]);
        expect([...after.files.keys()]).toEqual(['main.ink', questFile('the-postern')]);
        expect(after.files.get(questFile('the-postern'))).toBe(before.files.get(questFile('the-gate')));
        expect(after.knots.map((k) => k.id)).toEqual(before.knots.map((k) => k.id));
        expect(after.files.get(questFile('the-postern'))).toContain(`=== ${knotName(ENC)} ===\n# ink_id:${ENC}\n`);
    });

    it('renaming the encounter or the quest moves a comment and nothing that is played', () => {
        const before = writeInkSource(script({ choices: ['Knock'], paragraphs: ['A line.'] }));
        const after = writeInkSource(script({ choices: ['Knock'], paragraphs: ['A line.'], encounterName: 'The postern', questName: 'Another name' }));
        expect(after.knots).toEqual(before.knots);
        const played = (text: string) => text.split('\n').filter((l) => !l.startsWith('//'));
        expect(played(after.files.get(questFile('the-gate'))!)).toEqual(played(before.files.get(questFile('the-gate'))!));
    });

    it('the same game gives the same bytes, and the zip holds exactly the files', async () => {
        const source = writeInkSource(inkFixtureScript(readInkFixture('quests-and-loose')));
        const again = writeInkSource(inkFixtureScript(readInkFixture('quests-and-loose')));
        expect(Buffer.from(inkZip(again)).equals(Buffer.from(inkZip(source)))).toBe(true);
        const read = readZip(inkZip(source), { maxEntries: 100, maxEntryBytes: 1024 * 1024, maxTotalBytes: 4 * 1024 * 1024, maxRatio: 1000 });
        expect(new Map([...read].map(([name, bytes]) => [name, new TextDecoder().decode(bytes)]))).toEqual(new Map(source.files));
    });
});

describe('whose words they are', () => {
    it('the lines are the scene’s paragraphs in order, a line break making two, and nothing between them', () => {
        const source = writeInkSource(script({ paragraphs: ['First.', 'Second\nthird.', '   ', 'Fourth  with   gaps.'] }));
        expect(source.knots[0].lines.map((l) => l.text)).toEqual(['First.', 'Second', 'third.', 'Fourth with gaps.']);
        expect(source.blanks).toBe(0);
        expect(plays(script({ paragraphs: ['First.', 'Second\nthird.', '   ', 'Fourth  with   gaps.'] }))).toMatchObject({ ok: true });
    });

    it('a paragraph that begins with a character’s exact name and a colon is tagged, the name left in the line', () => {
        const fixture = inkFixtureScript(readInkFixture('speakers'));
        const source = writeInkSource(fixture);
        const tagged = source.knots[0].lines.map((l) => [l.text, l.tags.filter((t) => t.startsWith('speaker:'))]);
        expect(tagged).toEqual([
            ['Mara: These scales read light.', ['speaker:ckchr00000000000000000001']],
            // The longer name wins.
            ['Mara Quill: They read what I set them to read.', ['speaker:ckchr00000000000000000002']],
            // Two characters share the name: nobody.
            ['The Clerk: Next, please.', []],
            ['Old Tam: Nobody weighs fair before noon.', ['speaker:ckchr00000000000000000005']],
            ['Mara said nothing and put the ore back in the sack.', []],
            ['mara: lower case is not her name.', []],
            ['Old Tam : a space before the colon is not his line.', []],
            // An @-mention and a colon: the character mentioned, by id, though two share the name (owner, 2026-12-30).
            ['@The Clerk: The second clerk, by a mention of him.', ['speaker:ckchr00000000000000000004']],
            ['@Honest Weights: a quest is no speaker.', []],
            ['Then @Old Tam: in the middle is narration.', []],
            ['@Mara nods, and says nothing.', []],
        ]);
        expect(source.knots[0].lines[0].tags[0]).toBe('ink_id:ckenc00000000000000000001');
        expect(checkInkSource(inkCheckInput(source))).toMatchObject({ ok: true });
    });

    it('a paragraph of two lines by one speaker tags both', () => {
        const source = writeInkSource(script({ paragraphs: ['Mara: one\ntwo'] }));
        expect(source.knots[0].lines.map((l) => l.tags)).toEqual([[`ink_id:${ENC}`, `speaker:${MARA}`], [`speaker:${MARA}`]]);
        expect(checkInkSource(inkCheckInput(source))).toMatchObject({ ok: true });
    });

    it('a choice that is not one line is refused by its encounter and its number, never changed', () => {
        for (const bad of ['two\nlines', '   ', '']) {
            let thrown: unknown;
            try {
                writeInkSource(script({ choices: ['Fine', bad] }));
            } catch (err) {
                thrown = err;
            }
            expect(thrown).toBeInstanceOf(InkLineUnsafe);
            expect(thrown).toMatchObject({ encounterId: ENC, choice: 2 });
            // The refusal holds no word of the choice.
            expect((thrown as Error).message).not.toContain('two');
        }
    });
});

describe('an @-mention as the speaker (owner, 2026-12-30)', () => {
    const TWIN = 'ckchr00000000000000000002';
    const GONE = 'ckchr00000000000000000009';
    const mention = (id: string, text: string) => `<span data-mention="${id}">${text}</span>`;
    /** A scene stored as a save stores it (mentions kept), read as the export reads it, in the game of `script()` and a second Mara. */
    function mentioned(html: string, over: { twin?: boolean } = {}): GameScript {
        const base = script();
        const stored = storableSceneHtml(html, () => true);
        const scene = scriptScene('ckscn00000000000000000001', [BEAT], stored);
        return { ...base, game: { ...base.game, entries: over.twin ? [...base.game.entries, entry({ id: TWIN, kind: 'CHARACTER', name: 'Mara' })] : base.game.entries }, scenes: scene ? [scene] : [] };
    }
    const tagged = (s: GameScript) => writeInkSource(s).knots[0].lines.map((l) => [l.text, l.tags.filter((t) => t.startsWith('speaker:'))]);

    it('a mention of a character, then a colon, is that character’s line, the @Name left in it, and it plays back', () => {
        const s = mentioned(`<p>${mention(MARA, '@Mara')}: Open up.</p><p> ${mention(MARA, '@Mara')}: a space before the mention is no matter.</p>`);
        expect(tagged(s)).toEqual([
            ['@Mara: Open up.', [`speaker:${MARA}`]],
            ['@Mara: a space before the mention is no matter.', [`speaker:${MARA}`]],
        ]);
        expect(plays(s)).toMatchObject({ ok: true });
    });

    it('by its id, never its words: a mention whose name has changed since still names its character', () => {
        expect(tagged(mentioned(`<p>${mention(MARA, '@Old name')}: still her.</p>`))).toEqual([['@Old name: still her.', [`speaker:${MARA}`]]]);
    });

    it('a mention of what is no character, or of an entry the game no longer holds, names nobody', () => {
        const s = mentioned(`<p>${mention(QUEST, '@The Gate')}: a quest is no speaker.</p><p>${mention(GONE, '@Mara')}: nor an entry that is gone.</p>`);
        expect(tagged(s)).toEqual([
            ['@The Gate: a quest is no speaker.', []],
            ['@Mara: nor an entry that is gone.', []],
        ]);
        expect(plays(s)).toMatchObject({ ok: true });
    });

    it('a mention with no colon at once after it, or in the middle of a paragraph, names nobody', () => {
        const s = mentioned(`<p>${mention(MARA, '@Mara')} waves.</p><p>${mention(MARA, '@Mara')} : a space before the colon.</p><p>Then ${mention(MARA, '@Mara')}: in the middle.</p><p><strong>${mention(MARA, '@Mara')}</strong>: in bold is still the mention.</p>`);
        expect(tagged(s)).toEqual([
            ['@Mara waves.', []],
            ['@Mara : a space before the colon.', []],
            ['Then @Mara: in the middle.', []],
            ['@Mara: in bold is still the mention.', [`speaker:${MARA}`]],
        ]);
        expect(plays(s)).toMatchObject({ ok: true });
    });

    it('two characters who share a name: the mention names the one it is of; the name alone names nobody', () => {
        const s = mentioned(`<p>${mention(TWIN, '@Mara')}: the second one.</p><p>${mention(MARA, '@Mara')}: the first one.</p><p>Mara: which? Nobody.</p>`, { twin: true });
        expect(tagged(s)).toEqual([
            ['@Mara: the second one.', [`speaker:${TWIN}`]],
            ['@Mara: the first one.', [`speaker:${MARA}`]],
            ['Mara: which? Nobody.', []],
        ]);
        expect(plays(s)).toMatchObject({ ok: true });
    });

    it('a scene with no such mention is recorded as it was before: no list of mentions', () => {
        expect(mentioned(`<p>Mara: plain.</p><p>${mention(MARA, '@Mara')} waves.</p>`).scenes[0]).not.toHaveProperty('openingMentions');
        expect(mentioned(`<p>Plain.</p><p>${mention(MARA, '@Mara')}: hers.</p>`).scenes[0].openingMentions).toEqual([null, MARA]);
    });
});

describe('a quest whose file Windows keeps the name of (owner, 2026-12-30)', () => {
    it('keeps its file, and says which quests they are', () => {
        for (const slug of ['con', 'nul', 'com1', 'lpt9', 'aux', 'prn']) {
            const source = writeInkSource(script({ choices: ['Knock'], questSlug: slug }));
            expect([...source.files.keys()]).toEqual(['main.ink', `quests/${slug}.ink`]);
            expect(source.windowsReservedQuestIds).toEqual([QUEST]);
            // Beside it, the name its file holds: what the page names, whatever the quest's address is later.
            expect(source.windowsReservedNames).toEqual([slug]);
            expect(checkInkSource(inkCheckInput(source))).toMatchObject({ ok: true });
        }
        for (const slug of ['the-gate', 'com0', 'console', 'con-gate']) expect(writeInkSource(script({ choices: ['Knock'], questSlug: slug })).windowsReservedQuestIds).toEqual([]);
    });

    it('a quest with no encounter has no file, so nothing to say', () => {
        const base = script({ choices: ['Knock'] });
        const idle = entry({ id: 'ckqst00000000000000000002', kind: 'QUEST', slug: 'con', name: 'Idle' });
        const source = writeInkSource({ ...base, game: { ...base.game, entries: [...base.game.entries, idle] } });
        expect(source.windowsReservedQuestIds).toEqual([]);
        expect(source.windowsReservedNames).toEqual([]);
    });
});

describe('the playback', () => {
    const source = writeInkSource(script({ choices: ['Knock', 'Wait'], paragraphs: ['Mara: Open up.', 'Nobody came.'] }));
    const input = () => inkCheckInput(source);

    it('passes what was written', () => {
        expect(checkInkSource(input())).toEqual({ ok: true, turns: 4, knots: 1 });
    });

    it('fails a line, a tag, a choice or a blank that is not as written, by the encounter', () => {
        const changed = [
            (i: ReturnType<typeof input>) => (i.knots[0].lines[1].text = 'Nobody  came.'),
            (i: ReturnType<typeof input>) => i.knots[0].lines[0].tags.pop(),
            (i: ReturnType<typeof input>) => i.knots[0].lines.push({ text: 'One more.', tags: [] }),
            (i: ReturnType<typeof input>) => (i.knots[0].choices[1] = 'wait'),
            (i: ReturnType<typeof input>) => i.knots[0].choices.pop(),
            (i: ReturnType<typeof input>) => (i.knots[0].after[0] = 'Something else'),
        ];
        for (const change of changed) {
            const i = input();
            change(i);
            expect(checkInkSource(i)).toEqual({ ok: false, reason: 'INK_TEXT_CHANGED', knot: ENC, errors: 0, refused: 0 });
        }
    });

    it('a source changed after it was written is caught: a word, an escape taken away, a line dropped', () => {
        const file = questFile('the-gate');
        for (const edit of [(t: string) => t.replace('Nobody came.', 'Nobody came!'), (t: string) => t.replace('Mara: Open up. # speaker', 'Mara: Open up. \\# speaker'), (t: string) => t.replace('Nobody came.\n', '')]) {
            const i = input();
            i.files[file] = edit(i.files[file]);
            expect(i.files[file]).not.toBe(source.files.get(file));
            expect(checkInkSource(i)).toMatchObject({ ok: false, reason: 'INK_TEXT_CHANGED', knot: ENC });
        }
    });

    it('a line outside every knot is caught from the top: no knot’s playback would see it', () => {
        const main = source.files.get('main.ink')!;
        const file = questFile('the-gate');
        const outside: Array<(i: ReturnType<typeof input>) => void> = [
            // A line beside the header, as a name's comment broken in two would leave one.
            (i) => (i.files['main.ink'] = `${main}A line of nobody.\n`),
            // The same above the first knot of a quest's file, and a choice there, and a tag alone.
            (i) => (i.files[file] = `A line of nobody.\n${i.files[file]}`),
            (i) => (i.files[file] = `* A choice of nobody\n${i.files[file]}`),
            (i) => (i.files[file] = `# forged\n${i.files[file]}`),
        ];
        for (const change of outside) {
            const i = input();
            change(i);
            expect(checkInkSource(i)).toEqual({ ok: false, reason: 'INK_TEXT_CHANGED', knot: null, errors: 0, refused: 0 });
        }
        // The top is no turn of the script's: the bound and the count are the knots' own.
        expect(checkInkSource({ ...input(), turnsMax: 4 })).toEqual({ ok: true, turns: 4, knots: 1 });
    });

    it('stops past its turns, proving nothing', () => {
        expect(checkInkSource({ ...input(), turnsMax: 3 })).toEqual({ ok: false, reason: 'INK_CHECK_STOPPED', knot: null, errors: 0, refused: 0 });
        expect(checkInkSource({ ...input(), turnsMax: 4 })).toMatchObject({ ok: true });
    });

    it('an INCLUDE of a name we did not make is refused by the handler, and no file is opened', () => {
        const fs = jest.requireActual<typeof import('node:fs')>('node:fs');
        const opened: string[] = [];
        const spies = (['readFileSync', 'openSync', 'existsSync', 'statSync'] as const).map((name) =>
            jest.spyOn(fs, name).mockImplementation(((file: unknown) => {
                opened.push(String(file));
                throw new Error('a file was opened');
            }) as never),
        );
        try {
            for (const include of ['INCLUDE /etc/passwd', 'INCLUDE ../../package.json', 'INCLUDE quests/not-ours.ink']) {
                const i = input();
                i.files['main.ink'] = `${i.files['main.ink']}${include}\n`;
                expect(checkInkSource(i)).toMatchObject({ ok: false, reason: 'INK_COMPILE_FAILED', refused: 1 });
            }
        } finally {
            for (const spy of spies) spy.mockRestore();
        }
        expect(opened).toEqual([]);
    });

    it('answers in codes, ids and counts: never a line of the script, never the compiler’s words', () => {
        const i = input();
        i.files[questFile('the-gate')] = i.files[questFile('the-gate')].replace('Nobody came.', '{ Nobody came, unclosed');
        const answer = checkInkSource(i);
        expect(answer).toMatchObject({ ok: false, reason: 'INK_COMPILE_FAILED', knot: null });
        expect(JSON.stringify(answer)).not.toMatch(/Nobody|unclosed|Mara/);
    });
});
