/**
 * The play interview's questions and the code that picks the next one (Phase 17.2; D81). The file is original text held
 * to its shape; no question names a game, a studio or a person (a capital letter is only ever a sentence's first, or
 * "I"); every question asks about the author's own play and ends with a question mark. The picker follows a resource
 * the author got and never gave up, a move nobody said how they saw, a part listed and never played, and what was just
 * answered; it never asks a question this study has already asked in the same words; and the same study always gives
 * the same question.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { gameCanonicalJson, gameSha256Hex } from '@/lib/game/dissection/content-hash';
import { gameCode } from '@/lib/game/dissection/vocabulary';
import { foldQuestion, followUpSubjects, nextPlayQuestion, type AskedBefore, type ClaimSeen, type PickInput } from '@/lib/game/evidence/next-question';
import { PLAY_QUESTION_GROUPS, PLAY_QUESTION_TEMPLATES, PLAY_QUESTIONS_HASH, PLAY_QUESTIONS_VERSION, playTemplate, wordTemplate } from '@/lib/game/evidence/play-questions';
import { isGameReviewedPath } from '@/lib/launch/repo-facts';
import { NEVER_PRINTED } from '@/lib/game/evidence/vocabulary';
import { REPO_ROOT } from '../../helpers/repo-files';

const FILE = 'src/lib/game/evidence/play-questions.json';

describe('the question file', () => {
    it('holds about forty templates, every group but the follow-ups with several', () => {
        expect(PLAY_QUESTION_TEMPLATES.length).toBeGreaterThanOrEqual(38);
        expect(PLAY_QUESTION_TEMPLATES.length).toBeLessThanOrEqual(60);
        for (const group of PLAY_QUESTION_GROUPS) {
            const n = PLAY_QUESTION_TEMPLATES.filter((t) => t.group === group).length;
            expect([group, n >= (group === 'WHY' ? 2 : 3)]).toEqual([group, true]);
        }
    });

    it('asks the questions the roadmap names, in its words', () => {
        const words = new Set(PLAY_QUESTION_TEMPLATES.map((t) => t.wording));
        for (const q of [
            'What did you do most often in the last ten minutes?',
            'What did it cost?',
            'What did it give?',
            'What were you trying to get, just before you stopped?',
            'When did the game first let you try this without danger?',
            'What did you lose when you failed, and how did you get back?',
            'How did the game show you that it had worked?',
            'What did a place tell you that no one said aloud?',
            'When did you want to stop? What had just happened?',
        ])
            expect([q, words.has(q)]).toEqual([q, true]);
    });

    it('never names anything: a capital letter starts a sentence or is the word "I"', () => {
        const proper = (wording: string): string[] =>
            wording
                .replace(/\{name\}/g, '')
                .split(/(?<=[.?!])\s+/)
                .flatMap((sentence) => sentence.split(/\s+/).slice(1))
                .map((w) => w.replace(/^[“"(]+|[”"),.?!:;]+$/g, ''))
                .filter((w) => /^\p{Lu}/u.test(w) && w !== 'I');
        expect(proper('What did Lanternfall cost?')).toEqual(['Lanternfall']);
        for (const t of PLAY_QUESTION_TEMPLATES) expect([t.key, proper(t.wording)]).toEqual([t.key, []]);
    });

    it('asks rather than tells, nearly always about "you", and prints no word 17.1 bans', () => {
        // "What did it cost?" and "What did it give?" follow on from what the author did; every other question names them.
        const notAboutYou = PLAY_QUESTION_TEMPLATES.filter((t) => !/\byou\b|\byours?\b/i.test(t.wording)).map((t) => t.key);
        expect(notAboutYou).toEqual(['ten.cost', 'ten.gave']);
        for (const t of PLAY_QUESTION_TEMPLATES) {
            // A follow-up may first say what the AUTHOR marked; what it asks is still a question.
            expect([t.key, /\?$/.test(t.wording), t.follows !== undefined || !/[.!]\s/.test(t.wording)]).toEqual([t.key, true, true]);
            const printed = NEVER_PRINTED.filter((w) => new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '[- ]')}([^a-z]|$)`, 'i').test(t.wording));
            expect([t.key, printed]).toEqual([t.key, []]);
        }
    });

    it('is hashed as data, is the game wording counsel reads, and is the file the module loads', () => {
        const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, FILE), 'utf8')) as { version: number; templates: unknown[] };
        expect(PLAY_QUESTIONS_HASH).toBe(`sha256:${gameSha256Hex(gameCanonicalJson({ version: raw.version, templates: raw.templates }))}`);
        expect(PLAY_QUESTIONS_VERSION).toBe(raw.version);
        expect(isGameReviewedPath(FILE)).toBe(true);
    });

    it('a follow-up fills its one {name} with the author\'s words; another template takes none', () => {
        const unspent = playTemplate('follow.unspent')!;
        expect(wordTemplate(unspent, 'amber shards')).toContain('“amber shards”');
        expect(() => wordTemplate(unspent)).toThrow();
        expect(wordTemplate(playTemplate('ten.cost')!, 'ignored')).toBe('What did it cost?');
    });
});

const claim = (code: string, slots: ClaimSeen['slots'], over: Partial<ClaimSeen> = {}): ClaimSeen => ({ code: gameCode(code), slots, rejected: false, askGroup: 'TEN_MINUTES', ...over });
const asked = (key: string, state: AskedBefore['state'] = 'ANSWERED', text?: string): AskedBefore => ({ templateKey: key, text: text ?? playTemplate(key)!.wording, state });
const input = (over: Partial<PickInput> = {}): PickInput => ({ asked: [], last: null, claims: [], parts: [], ...over });

describe('the next question', () => {
    it('starts with the last ten minutes', () => {
        expect(nextPlayQuestion(input())).toEqual({ templateKey: 'ten.most_often', text: 'What did you do most often in the last ten minutes?' });
    });

    it('follows on from the answer just given', () => {
        const a = asked('ten.most_often');
        expect(nextPlayQuestion(input({ asked: [a], last: a }))?.templateKey).toBe('ten.cost');
        // Skipped, it leads nowhere of its own: what needs it waits.
        const s = asked('ten.most_often', 'SKIPPED');
        expect(nextPlayQuestion(input({ asked: [s], last: s }))?.templateKey).not.toBe('ten.cost');
    });

    it('follows a resource the author got and never gave up, in their own words', () => {
        const got = [claim('EARN', { gives: { name: 'Amber shards', kind: 'RESOURCE' } })];
        const a = asked('ten.gave');
        expect(nextPlayQuestion(input({ asked: [a], last: a, claims: got }))).toEqual({ templateKey: 'follow.unspent', text: wordTemplate(playTemplate('follow.unspent')!, 'Amber shards') });
        // Once a mark says it was spent (in any spelling of the same name), it is not asked about.
        const spent = [...got, claim('SPEND', { takes: { name: 'amber  SHARDS', kind: 'RESOURCE' } })];
        expect(followUpSubjects({ claims: spent, parts: [] }).unspent).toEqual([]);
        // Nor is anything a rejected mark names.
        expect(followUpSubjects({ claims: [claim('EARN', { gives: { name: 'Coin', kind: 'RESOURCE' } }, { rejected: true })], parts: [] }).unspent).toEqual([]);
    });

    it('follows a move nobody said how they saw, and stops once one was marked on an answer about seeing', () => {
        const marked = [claim('FAIL', { cause: { name: 'the tide', kind: 'RULE' } })];
        expect(followUpSubjects({ claims: marked, parts: [] }).noFeedback).toEqual(['FAIL']);
        expect(nextPlayQuestion(input({ claims: marked }))).toEqual({ templateKey: 'follow.no_sign', text: wordTemplate(playTemplate('follow.no_sign')!, 'fail') });
        expect(followUpSubjects({ claims: [...marked, claim('FAIL', { cause: { name: 'the tide', kind: 'RULE' } }, { askGroup: 'SEEING' })], parts: [] }).noFeedback).toEqual([]);
    });

    it('follows a part listed and never played', () => {
        expect(nextPlayQuestion(input({ parts: [{ name: 'the salt flats', discussed: true }, { name: 'the bell tower', discussed: false }] }))?.text).toBe(wordTemplate(playTemplate('follow.part')!, 'the bell tower'));
    });

    it('never asks again what this study asked in the same words, answered or skipped, whatever its case and spacing', () => {
        const unspent = wordTemplate(playTemplate('follow.unspent')!, 'Amber shards');
        const got = [claim('EARN', { gives: { name: 'Amber shards', kind: 'RESOURCE' } })];
        const before = [asked('follow.unspent', 'SKIPPED', `  ${unspent.toUpperCase()} `)];
        expect(foldQuestion(before[0]!.text)).toBe(foldQuestion(unspent));
        expect(nextPlayQuestion(input({ asked: before, claims: got }))?.text).not.toBe(unspent);
        // Every template asked: nothing is left, and the picker says so.
        const all = PLAY_QUESTION_TEMPLATES.filter((t) => t.follows === undefined).map((t) => asked(t.key));
        expect(nextPlayQuestion(input({ asked: all }))).toBeNull();
    });

    it('asks why only once there is something to ask why of', () => {
        const allButWhy = PLAY_QUESTION_TEMPLATES.filter((t) => t.follows === undefined && t.group !== 'WHY').map((t) => asked(t.key));
        expect(nextPlayQuestion(input({ asked: allButWhy }))).toBeNull();
        const seen = [claim('EARN', { gives: { name: 'coin', kind: 'RESOURCE' }, takes: { name: 'ore', kind: 'RESOURCE' } }, { askGroup: 'SEEING' }), claim('SPEND', { takes: { name: 'coin', kind: 'RESOURCE' } }, { askGroup: 'SEEING' })];
        expect(nextPlayQuestion(input({ asked: allButWhy, claims: seen }))?.templateKey).toBe('why.like_this');
    });

    it('asks what follows on from an answer only in the sitting of that answer, whose "it" it is', () => {
        const most = asked('ten.most_often');
        const cost = asked('ten.cost', 'SKIPPED');
        // "What did it cost?" skipped: "What did it give?" still follows on, in the same sitting.
        expect(nextPlayQuestion(input({ asked: [most, cost], sitting: [most, cost], last: cost }))?.templateKey).toBe('ten.gave');
        // In a later sitting the answer they follow on from is not there: none of them is asked, whatever group comes round.
        const followOn = PLAY_QUESTION_TEMPLATES.filter((t) => (t.after ?? []).length > 0).map((t) => t.key);
        expect(followOn).toEqual(expect.arrayContaining(['ten.cost', 'ten.gave', 'learn.first_try', 'see.worked']));
        const study: AskedBefore[] = [most];
        for (let i = 0; i < 60; i++) {
            const next = nextPlayQuestion(input({ asked: study, sitting: study.slice(1), last: study.length > 1 ? study[study.length - 1]! : null }));
            if (next === null) break;
            expect([next.templateKey, followOn.includes(next.templateKey)]).toEqual([next.templateKey, false]);
            study.push({ templateKey: next.templateKey, text: next.text, state: 'SKIPPED' });
        }
        expect(study.length).toBeGreaterThan(30);
    });

    it('a follow-up asked out of turn does not send the circle back to its start', () => {
        const before = [asked('ten.most_often'), asked('want.before_stop'), asked('follow.part', 'ANSWERED', wordTemplate(playTemplate('follow.part')!, 'the bell tower'))];
        expect(playTemplate(nextPlayQuestion(input({ asked: before }))!.templateKey)?.group).toBe('LEARNING');
    });

    it('goes round the groups from the last one asked, and the same study gives the same question', () => {
        const a = asked('want.before_stop');
        const once = nextPlayQuestion(input({ asked: [asked('ten.most_often'), a], last: null }));
        expect(playTemplate(once!.templateKey)?.group).toBe('LEARNING');
        expect(nextPlayQuestion(input({ asked: [asked('ten.most_often'), a], last: null }))).toEqual(once);
    });
});
