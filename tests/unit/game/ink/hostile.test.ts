/**
 * HOSTILE LINES (12.9, D75): lines and choices that are ink syntax to the letter come back WORD FOR WORD after the real
 * compiler has compiled the source and every knot has been played. The lines are a fixture's, read as a scene is stored.
 */
import { checkInkSource } from '@/lib/game/ink/check-thread';
import { inkCheckInput } from '@/lib/game/ink/check';
import { asInkPrints } from '@/lib/game/ink/escape';
import { writeInkSource } from '@/lib/game/ink/write';
import { inkFixtureScript, readInkFixture } from '../../../helpers/game-ink';

const script = inkFixtureScript(readInkFixture('hostile-lines'));
const source = writeInkSource(script);

describe('the hostile fixture', () => {
    it('holds at least twenty lines, among them the ones the prompt names', () => {
        const lines = script.scenes.flatMap((s) => s.paragraphs);
        expect(lines.length).toBeGreaterThanOrEqual(20);
        for (const named of ['See http://example.com/a for the map.', 'He wrote -> END on the wall.', 'The sign said {x} and nothing else.', 'INCLUDE /etc/passwd', '= a line that starts with an equals sign', 'TODO he never wrote the letter.', 'TODO : a colon after a space', 'TODO. Then nothing.']) expect(lines).toContain(named);
    });

    it('every line and every choice is what the author wrote, spaces joined as ink joins them', () => {
        const [knot] = source.knots;
        expect(knot.lines.map((l) => l.text)).toEqual(script.scenes.flatMap((s) => s.paragraphs).map(asInkPrints));
        expect(knot.choices).toEqual(['[Take] the {gold} -> DONE', '* + - = ~ # | \\', 'INCLUDE /etc/passwd', 'See http://example.com/b // now', '~ about the price']);
    });

    it('comes back word for word after compile and playback, and the compiler asks for no file but ours', () => {
        expect(checkInkSource(inkCheckInput(source))).toEqual({ ok: true, turns: source.knots[0].lines.length + source.knots[0].choices.length, knots: 1 });
    });

    it('a speaker whose name holds ink syntax is still tagged by id alone', () => {
        const last = source.knots[0].lines.at(-1)!;
        expect(last).toEqual({ text: 'A | B: a speaker whose name holds a bar.', tags: ['speaker:ckchr00000000000000000001'] });
    });

    it('unescaped, the same lines are not the author’s: the check is what proves the escapes', () => {
        const input = inkCheckInput(source);
        const file = source.knots[0].file;
        // Take every backslash of ours away again.
        let raw = '';
        const text = input.files[file];
        for (let i = 0; i < text.length; i++) raw += text.charAt(i) === '\\' ? text.charAt(++i) : text.charAt(i);
        input.files[file] = raw;
        expect(checkInkSource(input).ok).toBe(false);
    });
});
