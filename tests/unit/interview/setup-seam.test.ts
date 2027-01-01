/**
 * The setup seam (Phase 2.4, src/lib/interview/setup.ts) over 2.3's API: what
 * the sheet offers from `GET interview-packs` and the book's
 * `GET interview-defaults`, the previews, the start body it sends, the pack
 * names a refusal lists, and the setup carried through the new-interview
 * page's query. And the order a round's questions are shown in once a
 * rephrase replaced one (`askedInOrder`).
 */
import {
    CODE_SETUP_DEFAULTS,
    SETUP_API,
    interviewSetupQuery,
    isPanelSetup,
    loadSetupOptions,
    packOfName,
    panelSetup,
    previewEffects,
    sessionEstimate,
    setupFromQuery,
    startRequestBody,
} from '@/lib/interview/setup';
import { InterviewStartInput } from '@/app-layer/schemas/interview';
import { askedInOrder } from '@/app-layer/usecases/interview-state';
import type { QuestionRow } from '@/app-layer/repositories/interview.repository';
import type { DefaultsView } from '@/app-layer/usecases/interview-defaults';
import type { PacksView, PackView } from '@/app-layer/usecases/interview-packs';
import { PERSONAS_PER_SESSION_MAX, dialEffects, resolveDials } from '@/lib/interview/dial-settings';
import { PANEL_PERSONA_KEYS, PERSONA_KEYS, isGamePersona, isPanelPersona, personasFor } from '@/lib/interview/vocabulary';
import type { MountRefusal } from '@/lib/interview/pack-mount';
import { tokenBudgetFor } from '@/lib/interview/session-length';
import type { UsageMeter } from '@/lib/billing/view';

function persona(key: string, mountable: boolean, reason: MountRefusal = 'STRUCTURAL_RECORD_REFUSED'): PackView {
    return {
        name: `persona-${key}`,
        group: 'persona',
        key,
        displayName: key,
        version: 1,
        description: '',
        contentHash: 'sha256:0',
        coverage: null,
        evaluationCases: 3,
        mountable,
        refusal: mountable ? null : { reason, detail: 'x' },
        recordKind: mountable ? 'structural' : null,
    };
}

/** What the server would answer for a book whose defaults set depth and the personas (the book's layer). */
function server(bookLayer: { depth?: number; personaKeys?: string[] }, unmountable: string[] = [], medium: 'BOOK' | 'GAME' = 'BOOK') {
    const resolved = resolveDials({ book: bookLayer as never });
    const packs: PacksView = {
        recordMode: 'structural',
        personas: PERSONA_KEYS.map((k) => persona(k, !unmountable.includes(k))),
        craft: [],
        relations: [],
        mountable: 0,
        total: 0,
    };
    const defaults: DefaultsView = {
        stored: { depth: null, detail: null, personaKeys: null, offerRecommended: null, preferChoice: null, generatorsOff: null },
        effective: resolved.settings,
        sources: resolved.sources,
        effects: dialEffects(resolved.settings),
        personasOffered: [...personasFor(medium)],
    };
    // Phase 7.1 (D43): the month's usage against the plan, read beside the two (a failed read is null, never a refusal).
    const usage = {
        mode: 'SAAS',
        plan: 'FREE',
        period: '2026-12',
        questions: { used: 140, allowance: 150, remaining: 10 },
        deepSessions: 0,
        ai: { spentMicroUsd: 500_000, reservedMicroUsd: 0, ceilingMicroUsd: 2_000_000 },
        sessionMicroUsdPerToken: 15,
        canManageBilling: true,
    };
    const asked: string[] = [];
    const get = async <T,>(url: string): Promise<T> => {
        asked.push(url);
        if (url === SETUP_API.packs('ada')) return packs as T;
        if (url === SETUP_API.bookDefaults('ada', 'b 1')) return { defaults } as T;
        if (url === SETUP_API.usage('ada')) return usage as T;
        throw new Error(`unexpected ${url}`);
    };
    return { get, asked, defaults };
}

/** The same server with the usage read failing: the sheet still opens, with no meter. */
function serverWithoutUsage() {
    const s = server({});
    const get = async <T,>(url: string): Promise<T> => {
        if (url === SETUP_API.usage('ada')) throw new Error('unavailable');
        return s.get<T>(url);
    };
    return { get };
}

describe('loadSetupOptions (2.3: the packs and the book defaults)', () => {
    it('12.5: a game is offered its four voices and the Socratic one, and no panel; a book none of a game’s', async () => {
        const game = await loadSetupOptions('ada', 'b 1', server({}, [], 'GAME').get);
        expect(game.personas.map((p) => p.key)).toEqual(['socratic', 'game-player', 'game-systems-designer', 'game-producer', 'game-playtester']);
        expect(game.panelOffered).toBe(false);
        const book = await loadSetupOptions('ada', 'b 1', server({}).get);
        expect(book.personas.map((p) => p.key).filter(isGamePersona)).toEqual([]);
        expect(book.panelOffered).toBe(true);
    });

    it('reads both routes and offers the effective defaults, their sources and their effects', async () => {
        const s = server({ depth: 4, personaKeys: ['socratic', 'ruthless-editor'] });
        const o = await loadSetupOptions('ada', 'b 1', s.get);
        expect(s.asked.sort()).toEqual([SETUP_API.bookDefaults('ada', 'b 1'), SETUP_API.packs('ada'), SETUP_API.usage('ada')].sort());
        expect(o.usage?.questions).toEqual({ used: 140, allowance: 150, remaining: 10 });
        expect(SETUP_API.bookDefaults('ada', 'b 1')).toBe('/api/w/ada/books/b%201/interview-defaults');
        expect(o.maxPersonas).toBe(PERSONAS_PER_SESSION_MAX);
        expect(o.defaults).toEqual({ ...CODE_SETUP_DEFAULTS, depth: 4, personaKeys: ['socratic', 'ruthless-editor'] });
        expect(o.sources).toEqual({ depth: 'book', detail: 'code', personaKeys: 'book', offerRecommended: 'code', preferChoice: 'code', generatorsOff: 'code' });
        expect(o.effects).toEqual(s.defaults.effects);
        // Phase 4.3: the picker offers the six of 2.3; the panel is offered only through its preset.
        expect(o.personas.map((p) => p.key)).toEqual(PERSONA_KEYS.filter((k) => !isPanelPersona(k) && !isGamePersona(k)));
        expect(o.panel).toEqual({ mountable: true, refusal: null });
    });

    it('opens without a meter when the usage read fails (Phase 7.1)', async () => {
        const o = await loadSetupOptions('ada', 'b 1', serverWithoutUsage().get);
        expect(o.usage).toBeNull();
        expect(o.defaults).toEqual(CODE_SETUP_DEFAULTS);
    });

    it('offers the Panel preset only when all three of its personas mount, and never opens on a panel default', async () => {
        const one = await loadSetupOptions('ada', 'b 1', server({ personaKeys: [...PANEL_PERSONA_KEYS] }, ['panel-genre-specialist']).get);
        expect(one.panel).toEqual({ mountable: false, refusal: 'STRUCTURAL_RECORD_REFUSED' });
        expect(one.defaults.personaKeys).toEqual([]);
        const setup = panelSetup({ ...CODE_SETUP_DEFAULTS, depth: 4, personaKeys: ['socratic'] });
        expect(setup).toEqual({ ...CODE_SETUP_DEFAULTS, depth: 4, personaKeys: ['panel-target-reader', 'panel-ruthless-editor', 'panel-genre-specialist'] });
        expect(isPanelSetup(setup)).toBe(true);
        expect(isPanelSetup({ personaKeys: ['panel-target-reader', 'panel-ruthless-editor'] })).toBe(false);
        // The panel travels through the new-interview query and the start body the server accepts.
        const back = setupFromQuery(Object.fromEntries(new URLSearchParams(interviewSetupQuery({ scope: 'BOOK' }, setup))), 'BOOK');
        expect(back?.setup.personaKeys).toEqual([...PANEL_PERSONA_KEYS]);
        expect(InterviewStartInput.parse(startRequestBody({ scope: 'BOOK' }, setup)).personaKeys).toEqual([...PANEL_PERSONA_KEYS]);
    });

    it('carries a stress test session through the query (Phase 4.3) and the server’s schema', () => {
        const target = { scope: 'SELECTION' as const, elementIds: ['e1', 'e2'], relationIds: [], stressTestId: 'st1' };
        const back = setupFromQuery(Object.fromEntries(new URLSearchParams(interviewSetupQuery(target, CODE_SETUP_DEFAULTS))), 'BOOK');
        expect(back?.target).toEqual(target);
        expect(InterviewStartInput.parse(startRequestBody(target, CODE_SETUP_DEFAULTS)).stressTestId).toBe('st1');
        expect(() => InterviewStartInput.parse({ scope: 'SELECTION', elementIds: ['e1'], relationIds: ['r1'], stressTestId: 'st1' })).toThrow();
        expect(() => InterviewStartInput.parse({ scope: 'BOOK', stressTestId: 'st1' })).toThrow();
    });

    it('offers a persona that does not mount disabled, with its refusal, and never opens on it', async () => {
        const s = server({ personaKeys: ['socratic', 'gentle-mentor'] }, ['socratic']);
        const o = await loadSetupOptions('ada', 'b 1', s.get);
        expect(o.personas.find((p) => p.key === 'socratic')).toEqual({ key: 'socratic', mountable: false, refusal: 'STRUCTURAL_RECORD_REFUSED' });
        expect(o.personas.find((p) => p.key === 'gentle-mentor')).toEqual({ key: 'gentle-mentor', mountable: true, refusal: null });
        expect(o.defaults.personaKeys).toEqual(['gentle-mentor']);
    });

    it('fails when a read fails (the sheet says the options could not be loaded)', async () => {
        await expect(loadSetupOptions('ada', 'b', async () => Promise.reject(new Error('503')))).rejects.toThrow('503');
    });
});

it('previews the server effects for the defaults, and the same rule once a dial moves', async () => {
    const o = await loadSetupOptions('ada', 'b 1', server({ depth: 2 }).get);
    expect(previewEffects(o, o.defaults)).toBe(o.effects);
    const moved = { ...o.defaults, depth: 5, personaKeys: ['socratic' as const, 'target-reader' as const] };
    expect(previewEffects(o, moved)).toEqual(dialEffects(moved));
    expect(previewEffects(o, moved).ladderLayers).not.toBe(o.effects.ladderLayers);
    expect(previewEffects(o, moved).generationCallsPerRound).toBe(2);
});

it('sends personaKeys and both toggles in a body the start route accepts, for every target', () => {
    const setup = { ...CODE_SETUP_DEFAULTS, depth: 4, offerRecommended: false, preferChoice: true, personaKeys: ['socratic' as const, 'gentle-mentor' as const, 'ruthless-editor' as const] };
    for (const target of [{ scope: 'ELEMENT' as const, elementId: 'el-1' }, { scope: 'KIND' as const, kind: 'SETTING' as const }, { scope: 'BOOK' as const }]) {
        const body = startRequestBody(target, setup);
        const parsed = InterviewStartInput.safeParse(body);
        expect(parsed.success).toBe(true);
        expect(parsed.data).toMatchObject({ personaKeys: setup.personaKeys, offerRecommended: false, preferChoice: true, depth: 4 });
        expect(body).not.toHaveProperty('persona');
    }
    expect(startRequestBody({ scope: 'BOOK' }, CODE_SETUP_DEFAULTS)).toMatchObject({ personaKeys: [] });
});

it('names the persona or kind of a pack, and nothing for a name it does not know', () => {
    expect(packOfName('persona-socratic')).toEqual({ group: 'persona', key: 'socratic' });
    expect(packOfName('craft-timeline_event')).toEqual({ group: 'craft', kind: 'TIMELINE_EVENT' });
    expect(packOfName('persona-nobody')).toBeNull();
    expect(packOfName('craft-nothing')).toBeNull();
    expect(packOfName('<script>')).toBeNull();
});

it('round-trips a setup through the query, and refuses a query that names no interview', () => {
    const target = { scope: 'KIND' as const, kind: 'CHARACTER' as const };
    const setup = { depth: 5, detail: 1, personaKeys: ['ruthless-editor' as const, 'socratic' as const], offerRecommended: false, preferChoice: true, generatorsOff: ['LADDER' as const, 'SOURCES' as const], length: { mode: 'QUESTIONS' as const, questions: 40 } };
    expect(setupFromQuery(Object.fromEntries(new URLSearchParams(interviewSetupQuery(target, setup))), 'BOOK')).toEqual({ target, setup });
    expect(setupFromQuery({}, 'BOOK')).toBeNull();
    expect(setupFromQuery({ scope: 'ELEMENT' }, 'BOOK')).toBeNull();
    expect(setupFromQuery({ scope: 'KIND', kind: 'NOT_A_KIND' }, 'BOOK')).toBeNull();
    expect(setupFromQuery({ scope: 'BOOK', depth: '9', personas: 'nobody,socratic,socratic' }, 'BOOK')?.setup).toMatchObject({ depth: CODE_SETUP_DEFAULTS.depth, personaKeys: ['socratic'] });
    expect(setupFromQuery({ scope: 'BOOK', personas: PERSONA_KEYS.join(',') }, 'BOOK')?.setup.personaKeys).toHaveLength(PERSONAS_PER_SESSION_MAX);
});

it('shows a rephrase in the place of the question it replaced, and never the replaced one', () => {
    const row = (id: string, position: number, replacesQuestionId: string | null = null, superseded = false) =>
        ({ id, position, replacesQuestionId, supersededAt: superseded ? new Date() : null }) as unknown as QuestionRow;
    const rows = [row('a', 1, null, true), row('b', 2), row('c', 3), row('a2', 4, 'a', true), row('a3', 5, 'a2')];
    expect(askedInOrder(rows).map((q) => q.id)).toEqual(['a3', 'b', 'c']);
});

describe('sessionEstimate (Phase 7.1, D43: what a session draws on, shown before it starts)', () => {
    const meter = (remaining: number | null): UsageMeter => ({
        mode: 'SAAS',
        plan: remaining === null ? 'PRO' : 'FREE',
        period: '2026-12',
        questions: { used: remaining === null ? 900 : 150 - remaining, allowance: remaining === null ? null : 150, remaining },
        deepSessions: 0,
        ai: { spentMicroUsd: 0, reservedMicroUsd: 0, ceilingMicroUsd: 2_000_000 },
        sessionMicroUsdPerToken: 15,
        canManageBilling: true,
    });

    it('prices the token budget at the dearest token and says how many questions at most', () => {
        const setup = { ...CODE_SETUP_DEFAULTS, length: { mode: 'QUESTIONS' as const, questions: 8 } };
        expect(sessionEstimate(setup, meter(100))).toEqual({
            questionsAtMost: 8,
            costAtMostMicroUsd: Math.ceil(tokenBudgetFor(setup.length, setup.detail, setup.personaKeys.length) * 15),
            overAllowance: null,
        });
        expect(sessionEstimate({ ...CODE_SETUP_DEFAULTS, length: { mode: 'UNTIL_STOPPED' as const } }, meter(100)).questionsAtMost).toBeNull();
    });

    it('says when the month cannot take the session, and never on an unlimited plan', () => {
        const ask = (n: number) => ({ ...CODE_SETUP_DEFAULTS, length: { mode: 'QUESTIONS' as const, questions: n } });
        expect(sessionEstimate(ask(20), meter(10)).overAllowance).toBe('TOO_MANY');
        expect(sessionEstimate(ask(10), meter(10)).overAllowance).toBeNull();
        expect(sessionEstimate(CODE_SETUP_DEFAULTS, meter(0)).overAllowance).toBe('SPENT');
        expect(sessionEstimate(ask(300), meter(null)).overAllowance).toBeNull();
    });
});
