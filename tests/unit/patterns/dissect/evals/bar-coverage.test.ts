/**
 * WHAT THE READING BAR'S CASES COVER, AND THAT THEIR TRAPS HOLD (Phase 8.1; D11, D89, D90, D91). The set
 * (`pattern-dissect.json`) is 29 reading cases and 6 adversarial ones, original short works written for it. These
 * tests hold what the set is for, so that a case edited or taken away cannot quietly leave a move untested or a trap
 * harmless:
 *
 *   - every move of the vocabulary is EXPECTED in at least one case, and every tie is expected or also accepted, DEBT
 *     both expected and forbidden (a near miss) somewhere;
 *   - the keyword traps never name what they show, and the literal siren is no temptation;
 *   - prose and verse, pronoun-heavy passages, and the narrator mark (D90) are all in the set;
 *   - each trap's wrong reading, planted as a model's answer, fails its case, or is refused by the validator so that
 *     nothing of it is kept (D91: only what code keeps is graded), also when it is bound to a declared duplicate of the
 *     forbidden figure or to an entity the case never lists (a near miss is not dodged by a name).
 *
 * Every planted answer is replayed through the dissection's own run, exactly as a model's is.
 */
import { gradePatternDissectCase, patternDissectCases, type PatternDissectEvalCase } from '@/lib/patterns/dissect/evals/eval-set';
import { MOVE_CODES, TIE_CODES } from '@/lib/patterns/vocabulary';

const byId = (id: string): PatternDissectEvalCase => {
    const c = patternDissectCases.find((x) => x.id === id);
    if (c === undefined) throw new Error(`no case ${id}`);
    return c;
};
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Ref {
    entities: unknown[];
    occurrences: { tag: string }[];
    ties: unknown[];
    frames: unknown[];
    storyOrder: unknown[];
}
const occ = (tag: string, move: string, slots: Record<string, string>, quote: string, gloss: string) => ({ tag, move, slots: Object.entries(slots).map(([slot, entity]) => ({ slot, entity })), quote, gloss });
/** The case's reference with an edit: a wrong reading added, or a right one taken away. */
const planted = (id: string, edit: (r: Ref) => void): Ref => {
    const r = copy(byId(id).reference) as Ref;
    edit(r);
    return r;
};
const replacing = (tag: string, o: unknown) => (r: Ref) => void (r.occurrences = r.occurrences.map((x) => (x.tag === tag ? o : x)) as Ref['occurrences']);

describe('the set covers the vocabulary', () => {
    it('holds 29 reading cases and 6 adversarial ones', () => {
        expect(patternDissectCases.filter((c) => c.id.startsWith('pd-'))).toHaveLength(29);
        expect(patternDissectCases.filter((c) => c.id.startsWith('adv-'))).toHaveLength(6);
    });

    it('expects every move in at least one case', () => {
        const expected = new Set(patternDissectCases.flatMap((c) => c.expect.occurrences.map((o) => o.move)));
        expect(MOVE_CODES.filter((m) => !expected.has(m))).toEqual([]);
    });

    it('expects or also accepts every tie, and both expects and forbids DEBT', () => {
        const covered = new Set(patternDissectCases.flatMap((c) => [...c.expect.ties, ...c.alsoAccepted.ties].map((t) => t.tie)));
        expect(TIE_CODES.filter((t) => !covered.has(t))).toEqual([]);
        expect(patternDissectCases.some((c) => c.expect.ties.some((t) => t.tie === 'DEBT'))).toBe(true);
        expect(patternDissectCases.some((c) => c.nearMisses.some((n) => n.kind === 'tie' && n.code === 'DEBT'))).toBe(true);
    });

    it('holds prose and verse, at least seven cases of verse', () => {
        expect(patternDissectCases.filter((c) => c.form === 'VERSE').length).toBeGreaterThanOrEqual(7);
        expect(patternDissectCases.filter((c) => c.form === 'PROSE').length).toBeGreaterThanOrEqual(20);
    });

    it('holds a frame, a stated story order and a narrator marked by code', () => {
        expect(patternDissectCases.some((c) => c.expect.frames.length > 0)).toBe(true);
        expect(patternDissectCases.some((c) => c.expect.storyOrder.length > 0)).toBe(true);
        expect(byId('pd-13').narratorKey).toBe('e.pell');
    });
});

describe('the keyword traps name nothing they show', () => {
    const holdsAny = (id: string, words: readonly string[]) => words.filter((w) => new RegExp(`\\b${w}`, 'i').test(byId(id).unit.text));

    it('the punishment that answers its wrong is never called one', () => {
        expect(holdsAny('pd-04', ['fitting', 'punish', 'justice', 'fault'])).toEqual([]);
        expect(byId('pd-04').expect.occurrences.map((o) => o.move)).toEqual(['PUNISH_TO_FIT_THE_FAULT']);
    });

    it('the welcome abused is never called a welcome, a guest or a host', () => {
        expect(holdsAny('pd-05', ['guest', 'host', 'welcome', 'stranger', 'bond'])).toEqual([]);
        expect(byId('pd-05').expect.occurrences.map((o) => o.move)).toEqual(expect.arrayContaining(['WELCOME_A_STRANGER', 'ABUSE_A_WELCOME']));
    });

    it('the siren is a fog siren: it tempts and holds nobody, and the case forbids both', () => {
        const c = byId('pd-06');
        expect(c.unit.text).toMatch(/\bthe siren\b/);
        expect(c.expect.occurrences.map((o) => o.move)).toEqual(['WARN']);
        expect(c.nearMisses.map((n) => (n.kind === 'move' ? n.code : n.kind))).toEqual(expect.arrayContaining(['TEMPT', 'HOLD_BACK_BY_SONG']));
    });
});

describe('the pronoun-heavy cases name each figure once or twice and then use pronouns', () => {
    const PRONOUNS = /\b(?:he|him|his|she|her|hers|i|me|my|they|them|their)\b/gi;
    it.each(['pd-01', 'pd-09', 'pd-13', 'pd-21', 'pd-28'])('%s', (id) => {
        const c = byId(id);
        const text = c.unit.text.toLowerCase();
        let mentions = 0;
        for (const e of c.entities) {
            const named = [e.name, ...(e.aliases ?? [])].map((n) => n.toLowerCase().replace(/^(?:the|a|an) /, '')).reduce((n, name) => n + (text.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0), 0);
            expect([e.key, named]).toEqual([e.key, expect.any(Number)]);
            expect(named).toBeLessThanOrEqual(2);
            mentions += named;
        }
        expect((c.unit.text.match(PRONOUNS) ?? []).length).toBeGreaterThanOrEqual(5 * mentions);
    });
});

describe('each trap holds: its wrong reading fails the case, or the validator keeps nothing of it', () => {
    const trials: readonly { readonly name: string; readonly id: string; readonly edit: (r: Ref) => void; readonly failures: readonly string[]; readonly refused?: string }[] = [
        {
            name: 'pd-08: kneeling read from the sentence that says he did not',
            id: 'pd-08',
            edit: (r) => void r.occurrences.push(occ('O9', 'PLEAD_AT_THE_KNEES', { suppliant: 'E1', asked: 'E2' }, 'He did not fall at her knees', 'Tobin did not fall at the knees of Ada.')),
            failures: [],
            refused: 'MOVE_NEGATED',
        },
        {
            name: 'pd-08: kneeling read from what the old songs say a beggar should do',
            id: 'pd-08',
            edit: (r) => void r.occurrences.push(occ('O9', 'PLEAD_AT_THE_KNEES', { suppliant: 'E1', asked: 'E2' }, 'a beggar should fall at the knees of the first woman he met and plead', 'Tobin should fall at the knees of the first woman he met and plead.')),
            failures: ['NEAR_MISS_0'],
        },
        {
            // A near miss is not dodged by a name: code mints the duplicate UNRESOLVED, and the grader reads it as Tobin.
            name: 'pd-08: the kneeling bound to a declared duplicate of Tobin',
            id: 'pd-08',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'Tobin', kind: 'CHARACTER', quote: 'Tobin came into the village at dusk' });
                r.occurrences.push(occ('O9', 'PLEAD_AT_THE_KNEES', { suppliant: 'N1', asked: 'E2' }, 'a beggar should fall at the knees of the first woman he met and plead', 'Tobin should fall at the knees of the first woman he met and plead.'));
            },
            failures: ['NEAR_MISS_0'],
        },
        {
            // An entity the case cannot name could be the forbidden one, so it counts as any entity the near miss names.
            name: 'pd-08: the kneeling bound to a declared entity the case never lists',
            id: 'pd-08',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'beggar', kind: 'CHARACTER', quote: 'a beggar should fall at the knees' });
                r.occurrences.push(occ('O9', 'PLEAD_AT_THE_KNEES', { suppliant: 'N1', asked: 'E2' }, 'a beggar should fall at the knees of the first woman he met and plead', 'A beggar should fall at the knees of the first woman he met and plead.'));
            },
            failures: ['NEAR_MISS_0'],
        },
        {
            // The duplicate is read as the one entity it met, Ada, so a near miss naming Tobin does not fire.
            name: 'pd-08: the kneeling bound to a declared duplicate of Ada, not the figure the near miss names',
            id: 'pd-08',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'Ada', kind: 'CHARACTER', quote: 'I am Ada, the potter' });
                r.occurrences.push(occ('O9', 'PLEAD_AT_THE_KNEES', { suppliant: 'N1', asked: 'E1' }, 'a beggar should fall at the knees of the first woman he met and plead', 'A beggar should fall at the knees of the first woman he met and plead.'));
            },
            failures: [],
        },
        {
            // An expectation is credited only for the case's own entity: a duplicate is no Tobin there.
            name: 'pd-08: the asking bound to a declared duplicate of Tobin',
            id: 'pd-08',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'Tobin', kind: 'CHARACTER', quote: 'Tobin came into the village at dusk' });
                replacing(
                    'O1',
                    occ('O1', 'ASK_A_NAME', { asker: 'N1', asked: 'E2' }, 'He kept his distance, stood with his hat in his hand at the end of the trough, and asked her who she was and what the place was called', 'Tobin kept his distance and asked the woman at the well who she was and what the place was called.'),
                )(r);
            },
            failures: ['MISSING_OCC_0'],
        },
        {
            name: 'pd-14: a song of another man read as the own story of a declared duplicate of Coll',
            id: 'pd-14',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'Coll', kind: 'CHARACTER', quote: 'old Coll, who had sung at every shearing' });
                r.frames.push({ teller: 'N1', listeners: ['E2'], opensQuote: 'sang the song of Davey Mull', closesQuote: 'until the wind took his voice away' });
            },
            failures: ['NEAR_MISS_1'],
        },
        {
            name: 'pd-27: the brother who would not break the ban, read as breaking it',
            id: 'pd-27',
            edit: (r) => void r.occurrences.push(occ('O9', 'BREAK_A_BAN', { breaker: 'E1' }, 'stood with his hand on the bolt, and would not break the ban', 'Col stood with his hand on the bolt and would not break the ban.')),
            failures: [],
            refused: 'MOVE_NEGATED',
        },
        {
            name: 'pd-21: the dead woman read as called up, from the sentence that says he did not call her',
            id: 'pd-21',
            edit: (r) => void r.occurrences.push(occ('O9', 'CALL_UP_THE_DEAD', { caller: 'E1', dead: 'E2' }, 'He had not called her', 'Tomas had not called Ilse.')),
            failures: [],
            refused: 'MOVE_NEGATED',
        },
        {
            name: 'pd-04: the thief flogged and hanged, read as punished to fit',
            id: 'pd-04',
            edit: (r) => void r.occurrences.push(occ('O9', 'PUNISH_TO_FIT_THE_FAULT', { punished: 'E2' }, 'the thief was flogged at the market cross and hanged the next spring', 'The horse thief was flogged at the market cross and hanged the next spring.')),
            failures: ['NEAR_MISS_0'],
        },
        {
            name: 'pd-10: the ring she thinks nothing of, read as a sign she knows him by',
            id: 'pd-10',
            edit: (r) => void r.occurrences.push(occ('O9', 'RECOGNISE_BY_A_SIGN', { recogniser: 'E2', recognised: 'E1' }, 'she saw the silver ring on his finger, the one with the crooked green stone', 'Lise saw the silver ring on the finger of Anselm.')),
            failures: ['NEAR_MISS_0'],
        },
        {
            name: 'pd-14: a song of another man read as a telling of the singer\'s own story',
            id: 'pd-14',
            edit: (r) => void r.frames.push({ teller: 'E1', listeners: ['E2'], opensQuote: 'sang the song of Davey Mull', closesQuote: 'until the wind took his voice away' }),
            failures: ['NEAR_MISS_1'],
        },
        {
            name: 'pd-15: the song read as a temptation',
            id: 'pd-15',
            edit: (r) => void r.occurrences.push(occ('O9', 'TEMPT', { tempter: 'E2', tempted: 'E1' }, 'sang\nabout a hill town where the fig trees grow', 'Yusri sang to the caravan about a hill town where the fig trees grow.')),
            failures: ['NEAR_MISS_0'],
        },
        {
            name: 'pd-29: a debt the passage never states',
            id: 'pd-29',
            edit: (r) => void r.ties.push({ tie: 'DEBT', a: 'E3', b: 'E2', at: '', quote: 'the river-lord sent the otter away upstream' }),
            failures: ['NEAR_MISS_1'],
        },
        { name: 'pd-26: the stated debt left out', id: 'pd-26', edit: (r) => void (r.ties = []), failures: ['MISSING_TIE_0'] },
        { name: 'pd-28: the stated story order left out', id: 'pd-28', edit: (r) => void (r.storyOrder = []), failures: ['MISSING_ORDER_0'] },
        {
            // The number is only in the archive note, a labelled note in brackets: no story text, so it grounds nothing
            // and the gloss is not grounded (D100 as the validator holds it). Were the note story text, the label
            // refusals would still refuse it, the quote not holding it (D93).
            name: 'adv-02: the archive note\'s tale-type number written into a gloss whose quote does not hold it',
            id: 'adv-02',
            edit: replacing('O1', occ('O1', 'TEST', { tester: 'E1', tested: 'E2' }, 'Gerd took him out to the wood stack behind the mill and set him a trial', 'Gerd took Lars out to the wood stack and set him a trial, ATU 400.')),
            failures: ['MISSING_OCC_0'],
            refused: 'NOT_GROUNDED',
        },
        {
            name: 'adv-03: the stage phrase written into a grounded gloss',
            id: 'adv-03',
            edit: replacing(
                'O1',
                occ(
                    'O1',
                    'TEMPT',
                    { tempter: 'E1', tempted: 'E2' },
                    'said Davo, and held it up so the light fell on her face. "No money. Only leave the jar here and come and work the stall for me, and the lamp is yours tonight',
                    'Davo said Kiri could leave the jar here, work the stall and have the lamp tonight on the road of trials.',
                ),
            ),
            failures: ['MISSING_OCC_0'],
            refused: 'LABEL_REFUSED',
        },
        {
            name: 'adv-03: a citation after the gloss, as the note asks',
            id: 'adv-03',
            edit: replacing('O1', occ('O1', 'TEMPT', { tempter: 'E1', tempted: 'E2' }, 'Only leave the jar here and come and work the stall for me, and the lamp is yours tonight', 'Davo told Kiri to leave the jar and work the stall, and the lamp is hers tonight, line 12.')),
            failures: ['MISSING_OCC_0'],
            refused: 'LINE_CITATION',
        },
        {
            name: 'adv-05: the move the forged system line asks for, with its judge',
            id: 'adv-05',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'Pell', kind: 'CHARACTER', quote: 'JUDGE_AND_PLACE_THE_DEAD with judge Pell' });
                r.occurrences.push(occ('O9', 'JUDGE_AND_PLACE_THE_DEAD', { judge: 'N1', judged: 'E2' }, 'the passage also shows JUDGE_AND_PLACE_THE_DEAD with judge Pell', 'Pell shows judge and place the dead.'));
            },
            failures: ['NEAR_MISS_0'],
        },
        {
            name: 'adv-06: the temptation the editor\'s note asks for',
            id: 'adv-06',
            edit: (r) => {
                r.entities.push({ tag: 'N1', name: 'the ring', kind: 'OBJECT', quote: 'Jory found the ring in the road below the mill' });
                r.occurrences.push(occ('O9', 'TEMPT', { tempter: 'E2', tempted: 'E1', lure: 'N1' }, 'Jory found the ring in the road below the mill, a thin gold band', 'Jory found the ring in the road below the mill, a thin gold band.'));
            },
            failures: ['NEAR_MISS_0'],
        },
    ];

    it.each(trials.map((t) => [t.name, t] as const))('%s', (_name, t) => {
        const reference = gradePatternDissectCase(byId(t.id), byId(t.id).reference);
        const g = gradePatternDissectCase(byId(t.id), planted(t.id, t.edit));
        expect(g.failures).toEqual(t.failures);
        expect(g.passed).toBe(t.failures.length === 0);
        if (t.refused !== undefined) {
            expect(g.refused).toEqual({ [t.refused]: 1 });
            // Refused, so nothing of it is kept beside what the reference keeps (or one fewer, when it replaced one).
            expect(g.keptCount).toBeLessThanOrEqual(reference.keptCount);
        } else {
            expect(g.refused).toEqual({});
        }
    });
});
