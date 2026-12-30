/**
 * "What I found" (Phase 17.2; D81): the author's kept marks read back through the logic engine, as 17.1's input shape
 * reads a recorded study. A loop of three things the author named is shown with its path, in their names; a lesson
 * before a test is TRUE in the order they played, naming both marks; an absence is worded only when every listed part
 * was read, and otherwise is not known, naming the parts that were not (a sitting with no part named among them); a mark
 * the shape cannot take is counted, never fatal; nothing kept is "not assessed".
 *
 * Every game here is invented for the test.
 */
import { gameCode } from '@/lib/game/dissection/vocabulary';
import { foundInStudy, studyDissection, UNPLACED_PART, type FoundInput } from '@/lib/game/evidence/found';

type Claim = FoundInput['claims'][number];
const R = (name: string) => ({ name, kind: 'RESOURCE' });
const I = (name: string) => ({ name, kind: 'ITEM' });
const S = (name: string) => ({ name, kind: 'SKILL' });
const c = (id: string, move: string, slots: Claim['slots'], noteId: string | null = `n-${id}`): Claim => ({ id, code: gameCode(move), slots, noteId });

/** Two sittings in the quarry, the market read through; the notes in the order written. */
function study(claims: Claim[], over: Partial<FoundInput> = {}): FoundInput {
    return {
        units: [
            { id: 'u1', name: 'the quarry', state: 'READ' },
            { id: 'u2', name: 'the market', state: 'READ' },
        ],
        sessions: [
            { id: 's1', unitId: 'u1' },
            { id: 's2', unitId: 'u2' },
        ],
        claims,
        notes: claims.flatMap((x, i) => (x.noteId ? [{ id: x.noteId, sessionId: i < 2 ? 's1' : 's2' }] : [])),
        ...over,
    };
}

const LOOP = [c('sell', 'TURN_INTO', { takes: R('Ore'), gives: R('coin') }), c('buy', 'SPEND', { takes: R('Coin'), gives: I('pick') }), c('dig', 'EARN', { takes: I('pick'), gives: R('ore') })];

describe('what I found', () => {
    it('is not assessed with nothing kept', () => {
        expect(foundInStudy(study([]))).toEqual({ state: 'NOT_ASSESSED', reason: 'NO_KEPT_CLAIM' });
    });

    it('a loop of three things is shown with its path in the author\'s names, one name for each spelling of a thing', () => {
        const f = foundInStudy(study(LOOP));
        expect(f.state).toBe('ASSESSED');
        if (f.state !== 'ASSESSED') return;
        expect(f.loops.length).toBe(1);
        const path = f.loops[0]!.path;
        expect(path[0]).toBe(path[path.length - 1]);
        expect(new Set(path.map((p) => p.toLowerCase()))).toEqual(new Set(['ore', 'coin', 'pick']));
        expect(f.groups.map((g) => g.group)).toEqual(['ECONOMY']);
        expect(f.groups[0]!.claimIds).toEqual(['sell', 'buy', 'dig']);
    });

    it('says "no loop was found" only when every listed part was read and none was', () => {
        const straight = [c('sell', 'TURN_INTO', { takes: R('ore'), gives: R('coin') })];
        const read = foundInStudy(study(straight));
        expect(read.state === 'ASSESSED' && read.noLoopFound).toBe(true);
        const notRead = foundInStudy(study(straight, { units: [{ id: 'u1', name: 'the quarry', state: 'READ' }, { id: 'u2', name: 'the market', state: 'CUT' }] }));
        expect(notRead.state === 'ASSESSED' && notRead.noLoopFound).toBe(false);
        // A sitting that named no part is a part nobody read.
        const unplaced = foundInStudy(study(straight, { sessions: [{ id: 's1', unitId: null }, { id: 's2', unitId: null }] }));
        expect(unplaced.state === 'ASSESSED' && [unplaced.noLoopFound, unplaced.unplaced]).toEqual([false, true]);
    });

    it('a lesson before its test is TRUE in the order played, naming both marks', () => {
        const f = foundInStudy(study([c('lesson', 'SHOW_HOW', { skill: S('dodging') }), c('x', 'EARN', { gives: R('coin') }), c('trial', 'TEST_A_SKILL', { skill: S('Dodging') })]));
        expect(f.state === 'ASSESSED' && f.lessons).toEqual([{ skill: 'dodging', value: 'TRUE', taught: 'lesson', tested: 'trial', partsNotRead: [] }]);
    });

    it('a test with no lesson before it: an absence where every part was read, not known naming the parts otherwise', () => {
        const claims = [c('trial', 'TEST_A_SKILL', { skill: S('dodging') }), c('x', 'EARN', { gives: R('coin') }), c('lesson', 'SHOW_HOW', { skill: S('dodging') })];
        const read = foundInStudy(study(claims));
        expect(read.state === 'ASSESSED' && read.lessons.map((l) => l.value)).toEqual(['NOT_FOUND']);
        const cut = foundInStudy(study(claims, { units: [{ id: 'u1', name: 'the quarry', state: 'READ' }, { id: 'u2', name: 'the market', state: 'CUT' }] }));
        expect(cut.state === 'ASSESSED' && cut.lessons).toEqual([{ skill: 'dodging', value: 'UNKNOWN', taught: null, tested: null, partsNotRead: ['the market'] }]);
    });

    it('a mark the shape cannot take is counted and left out, never fatal', () => {
        const f = foundInStudy(study([...LOOP, c('odd', 'TURN_INTO', { takes: R('coin'), gives: R('Coin') })]));
        expect(f.state === 'ASSESSED' && [f.leftOut, f.loops.length]).toEqual([1, 1]);
    });

    it('hands the engine keys, never the author\'s names', () => {
        const { dissection } = studyDissection(study(LOOP, { sessions: [{ id: 's1', unitId: null }, { id: 's2', unitId: 'u2' }] }));
        expect(dissection.entities.map((e) => e.key)).toEqual(['e1', 'e2', 'e3']);
        expect(JSON.stringify(dissection)).not.toMatch(/ore|coin|pick|quarry|market/i);
        expect(dissection.parts.map((p) => p.key)).toContain(UNPLACED_PART);
    });
});
