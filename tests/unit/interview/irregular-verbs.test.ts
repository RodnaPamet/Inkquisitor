/**
 * THE IRREGULAR VERB FOLD (D103, D104): grounding meets an irregular past or participle with its verb, in both
 * directions, and nothing else moves. Each grounded pair is built so the verb decides it (three content tokens, so a
 * missed verb is 2/3, under the threshold), an invented clause is still refused, every form the module leaves out is
 * still apart from its verb, the stored-key tokenisers are unchanged, and the table is one form to one verb.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { foldIrregular, IRREGULAR_VERB_ROWS, NOT_FOLDED, thirdPersonOf } from '@/lib/interview/irregular-verbs';
import { contentTokens, GROUNDING_THRESHOLD, groundSentence, stem, STOP_WORDS } from '@/lib/interview/text';

const rows = IRREGULAR_VERB_ROWS.map((r) => r.split(' '));
const verbs = rows.map(([verb]) => verb);
const forms = rows.flatMap(([, ...f]) => f);
const supported = (sentence: string, source: string) => groundSentence(sentence, [source]).supported;

describe('grounding meets an irregular form with its verb, both ways', () => {
    const PAIRS: ReadonlyArray<readonly [string, string]> = [
        ['Kiri shakes the jar.', 'Kiri shook the jar.'],
        ['Kiri takes the jar.', 'Kiri took the jar.'],
        ['Kiri takes the jar.', 'Kiri had taken the jar.'],
        ['Kiri drinks the wine.', 'Kiri drank the wine.'],
        ['Kiri drinks the wine.', 'Kiri had drunk the wine.'],
        ['Kiri wakes the guard.', 'Kiri woke the guard.'],
        ['Kiri wakes the guard.', 'Kiri has woken the guard.'],
        ['Kiri tells the story.', 'Kiri told the story.'],
        ['Kiri brings the lamp.', 'Kiri brought the lamp.'],
        ['Kiri goes home.', 'Kiri went home.'],
        ['Kiri freezes the river.', 'Kiri froze the river.'],
        // The folds the D104 rule admits (owner decisions, 2026-12-29): the form itself is the verb in prose.
        ['Kiri sees the boat.', 'Kiri saw the boat.'],
        ['Kiri finds the ring.', 'Kiri found the ring.'],
        ['Kiri falls from the wall.', 'Kiri fell from the wall.'],
        ['Kiri lays the table.', 'Kiri laid the table.'],
        ['Kiri lies in the grave.', 'Kiri has lain in the grave.'],
        ['Kiri lights the lamp.', 'Kiri lit the lamp.'],
        ['Kiri feeds the horse.', 'Kiri fed the horse.'],
        ['Kiri leads the horse.', 'Kiri led the horse.'],
        ['Kiri rings the bell.', 'Kiri rang the bell.'],
        ['Kiri springs the trap.', 'Kiri sprang the trap.'],
        ['Kiri springs the trap.', 'Kiri has sprung the trap.'],
        ['Kiri strings the bow.', 'Kiri strung the bow.'],
        ['Kiri means the oath.', 'Kiri meant the oath.'],
        ['Kiri sinks the boat.', 'Kiri sank the boat.'],
        ['Kiri sinks the boat.', 'Kiri has sunk the boat.'],
        ['Kiri sticks the blade.', 'Kiri stuck the blade.'],
        ['Kiri tears the letter.', 'Kiri tore the letter.'],
        ['Kiri tears the letter.', 'Kiri has torn the letter.'],
        ['Kiri bears the burden.', 'Kiri has borne the burden.'],
        ['Kiri spells the name.', 'Kiri spelt the name.'],
        ['Kiri leans the spear.', 'Kiri leant the spear.'],
        // The archaic forms of the pinned catalogue works.
        ['Kiri speaks the oath.', 'Kiri spake the oath.'],
        ['Kiri works the iron.', 'Kiri wrought the iron.'],
        ['Kiri begets a son.', 'Kiri begat a son.'],
        ['Kiri dares the climb.', 'Kiri durst the climb.'],
        // The -ing gap closed for the verbs whose own stem the stripper cuts short.
        ['Kiri bleeds from the cut.', 'Kiri is bleeding from the cut.'],
        ['Kiri breeds the hounds.', 'Kiri is breeding the hounds.'],
        ['Kiri speeds the cart.', 'Kiri is speeding the cart.'],
        ['Kiri springs the trap.', 'Kiri is springing the trap.'],
        ['Kiri strings the bow.', 'Kiri is stringing the bow.'],
    ];

    it.each(PAIRS)('%s ⇄ %s', (present, past) => {
        // The case is real: without the fold the verb is the one token the other side lacks.
        const [p, q] = [contentTokens(present), contentTokens(past)];
        expect(p).toHaveLength(3);
        expect(p.filter((t) => !q.includes(t))).toHaveLength(1);
        expect((p.length - 1) / p.length).toBeLessThan(GROUNDING_THRESHOLD);
        expect(groundSentence(present, [past])).toEqual({ supported: true, coverage: 1, unsupportedNames: [] });
        expect(groundSentence(past, [present])).toEqual({ supported: true, coverage: 1, unsupportedNames: [] });
    });

    it('a participle grounds the past of the same verb, and the reverse', () => {
        expect(supported('Kiri had taken the jar.', 'Kiri took the jar.')).toBe(true);
        expect(supported('Kiri woke the guard.', 'Kiri has woken the guard.')).toBe(true);
    });

    it('the names check is not folded: a capitalised word the sources lack is still unsupported', () => {
        expect(groundSentence('Kiri took the jar to Davo.', ['Kiri takes the jar.']).unsupportedNames).toEqual(['Davo']);
    });
});

describe('what the fold does not ground', () => {
    it('an invented clause with an irregular verb the source does not hold is still refused', () => {
        const source = 'Kiri shook her head.';
        expect(supported('Kiri shakes her head.', source)).toBe(true);
        expect(supported('Kiri shakes her head and stole the lamp from the stall.', source)).toBe(false);
        expect(supported('Kiri drank the wine.', source)).toBe(false);
        // Another irregular verb is another verb: took grounds neither gives nor gave.
        expect(supported('Kiri gives the jar.', 'Kiri took the jar.')).toBe(false);
        expect(supported('Kiri gave the jar.', 'Kiri took the jar.')).toBe(false);
    });

    it.each([
        ['Kiri leaves the hall.', 'Kiri left the hall.'],
        ['Kiri grinds the corn.', 'Kiri ground the corn.'],
        ['Kiri winds the rope.', 'Kiri wound the rope.'],
        ['Kiri binds the gate.', 'Kiri bound the gate.'],
        ['Kiri rises at dawn.', 'Kiri rose at dawn.'],
        ['Kiri draws the map.', 'Kiri drew the map.'],
        ['Kiri lies on the bed.', 'Kiri lay on the bed.'],
        ['Kiri rends the cloak.', 'Kiri rent the cloak.'],
        ['Kiri rings the bell.', 'Kiri has rung the bell.'],
        ['Kiri shoots the deer.', 'Kiri shot the deer.'],
        ['Kiri bears the child.', 'Kiri bore the child.'],
        ['Kiri bears the child.', 'The child was born to Kiri.'],
        ['Kiri dives into the lake.', 'Kiri dove into the lake.'],
        ['Kiri bites the bread.', 'Kiri bit the bread.'],
        ['Kiri cleaves the log.', 'Kiri clove the log.'],
        ['Kiri cleaves the log.', 'Kiri has cleft the log.'],
        ['Kiri abides the storm.', 'Kiri abode the storm.'],
        ['Kiri slays the wolf.', 'Kiri slew the wolf.'],
    ])('a form the module leaves out still does not meet the verb it looks like: %s / %s', (present, past) => {
        expect(supported(present, past)).toBe(false);
        expect(supported(past, present)).toBe(false);
    });

    it('every excluded form folds to itself and is folded from no row (lay is a verb of its own, never lie’s form)', () => {
        for (const form of NOT_FOLDED) {
            expect([form, foldIrregular(stem(form))]).toEqual([form, stem(form)]);
            expect([form, forms.includes(form)]).toEqual([form, false]);
        }
        expect(NOT_FOLDED.filter((f) => verbs.includes(f))).toEqual(['lay']);
        expect(foldIrregular(stem('lay'))).not.toBe(foldIrregular(stem('lie')));
    });

    it('the collisions the header accepts do fold (the header says what the rule lets through, and it is true)', () => {
        const accepted: ReadonlyArray<readonly [string, string]> = [
            ['thoughts', 'think'], ['thought', 'think'], ['given', 'give'], ['drunk', 'drink'], ['broke', 'break'], ['spat', 'spit'],
            ['bent', 'bend'], ['hung', 'hang'], ['felt', 'feel'], ['stole', 'steal'], ['founded', 'find'], ['founding', 'find'],
            ['saws', 'see'], ['sawed', 'see'], ['felled', 'fall'], ['lit', 'light'], ['fed', 'feed'], ['ranged', 'ring'],
            ['ranging', 'ring'], ['spelt', 'spell'], ['sated', 'sit'], ['droves', 'drive'], ['spokes', 'speak'], ['smelted', 'smell'],
            ['dugs', 'dig'], ['lent', 'lend'], ['met', 'meet'],
        ];
        for (const [word, verb] of accepted) expect([word, foldIrregular(stem(word))]).toEqual([word, stem(verb)]);
        const header = fs.readFileSync(path.join(process.cwd(), 'src/lib/interview/irregular-verbs.ts'), 'utf8');
        const rule = header.slice(header.indexOf('THE RULE.'), header.indexOf('WHAT ELSE IS FOLDED'));
        for (const [word] of accepted) expect([word, new RegExp(`\\b${word}\\b`, 'i').test(rule)]).toEqual([word, true]);
    });

    it('the header lists every excluded form, so the reasons stay beside the list', () => {
        const source = fs.readFileSync(path.join(process.cwd(), 'src/lib/interview/irregular-verbs.ts'), 'utf8');
        const leftOut = source.slice(source.indexOf('WHAT IS LEFT OUT'), source.indexOf('A change to this table'));
        expect(leftOut.length).toBeGreaterThan(0);
        for (const form of NOT_FOLDED) expect([form, new RegExp(`\\b${form}\\b`).test(leftOut)]).toEqual([form, true]);
    });
});

describe('the stored-key tokenisers are unchanged (D104)', () => {
    it('contentTokens and stem keep every irregular form as written', () => {
        expect(contentTokens('Kiri shook her head')).toEqual(['kiri', 'shook', 'head']);
        expect(contentTokens('Kiri took the jar, drank the wine and woke the guard')).toEqual(['kiri', 'took', 'jar', 'drank', 'wine', 'woke', 'guard']);
        expect(['shook', 'taken', 'given', 'woken', 'misled', 'freezes', 'goes'].map(stem)).toEqual(['shook', 'taken', 'given', 'woken', 'misl', 'freez', 'goe']);
    });

    it('the fold never changes how many tokens a sentence has (every coverage denominator stays)', () => {
        // One of three tokens found: the denominator is the sentence's three tokens, folded or not.
        expect(groundSentence('Kiri took the jar.', ['Kiri gives.']).coverage).toBeCloseTo(1 / 3);
        expect(groundSentence('Kiri took the jar.', ['Kiri takes.']).coverage).toBeCloseTo(2 / 3);
    });
});

describe('the table', () => {
    it('folds every listed form, and each -s form stem() keeps apart, to its verb', () => {
        for (const [verb, ...formsOf] of rows) {
            for (const form of formsOf) expect([form, foldIrregular(stem(form))]).toEqual([form, stem(verb)]);
            expect([verb, foldIrregular(stem(thirdPersonOf(verb)))]).toEqual([verb, stem(verb)]);
        }
        expect(['goes', 'freezes', 'freezing', 'undergoes', 'undoes'].map((w) => foldIrregular(stem(w)))).toEqual(['go', 'freeze', 'freeze', 'undergo', 'undo']);
        // The -ing gap closed for the five verbs whose own stem is cut short, speed's regular past with it.
        expect(['bleeding', 'breeding', 'speeding', 'speeded', 'springing', 'stringing'].map((w) => foldIrregular(stem(w)))).toEqual(['bleed', 'breed', 'speed', 'speed', 'spring', 'string'].map(stem));
        // The short participles stem() does not cut stay apart, as the header names.
        expect(['going', 'lying'].map((w) => foldIrregular(stem(w)))).toEqual(['going', 'lying']);
    });

    it('leaves every other token as it is', () => {
        for (const t of ['kiri', 'jar', 'take', 'shake', 'walk', 'left', 'rose', 'drew', 'lay', 'bound', '']) expect(foldIrregular(t)).toBe(t);
    });

    it('is idempotent', () => {
        for (const t of [...forms, ...verbs, 'goes', 'freezes'].map(stem)) expect([t, foldIrregular(foldIrregular(t))]).toEqual([t, foldIrregular(t)]);
    });

    it('has no duplicate form, and no form maps to two verbs or is itself a verb', () => {
        expect(new Set(verbs).size).toBe(verbs.length);
        expect(new Set(forms).size).toBe(forms.length);
        const stemmed = forms.map(stem);
        expect(new Set(stemmed).size).toBe(stemmed.length);
        const stemmedVerbs = new Set(verbs.map(stem));
        expect(stemmed.filter((s) => stemmedVerbs.has(s))).toEqual([]);
        // A listed form that stem() already meets with its verb would be a dead entry.
        for (const [verb, ...formsOf] of rows) for (const form of formsOf) expect([form, stem(form) === stem(verb)]).toEqual([form, false]);
        expect([...verbs].sort()).toEqual(verbs);
    });

    it('no verb, form or folded token is a stop word, so a folded token always counts', () => {
        expect([...verbs, ...forms].filter((w) => STOP_WORDS.has(w))).toEqual([]);
        const tokens = [...forms, ...verbs, 'goes', 'freezes', 'undergoes', 'undoes'].map((w) => stem(w));
        expect([...tokens, ...tokens.map((t) => foldIrregular(t))].filter((t) => STOP_WORDS.has(t))).toEqual([]);
    });

    it('is lower case words of letters, one space apart', () => {
        for (const row of IRREGULAR_VERB_ROWS) expect([row, /^[a-z]+(?: [a-z]+)+$/.test(row)]).toEqual([row, true]);
    });
});
