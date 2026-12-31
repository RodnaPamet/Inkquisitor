/**
 * The evidence kinds (17.1): the eight of the specification, each with a locator code checks again against what the
 * application itself holds, each refusal its own code; nothing is passed for want of holdings; telemetry counts for the
 * author's own builds only; and a claim is one of three statuses, its figure never without its unit, its samples, the
 * game's version and the platform.
 */
import {
    checkEvidence,
    CLAIM_STATUSES,
    claimSchema,
    EVIDENCE_KINDS,
    EVIDENCE_REFUSALS,
    evidenceKindsBehind,
    evidenceSchema,
    EXPERIMENT_PART_KINDS,
    gameNumberSchema,
    WEB_QUOTE_MAX_CHARS,
    type Evidence,
    type EvidenceHeld,
} from '@/lib/game/dissection/evidence';

const H = (c: string) => c.repeat(64);
const NOTE = 'I sold the ore at the market and bought a pick with the coin.';
const MANUAL = 'Chapter two.\n\nA pick lets you dig “twice as fast” in the quarry, and it never wears out.';

const items = {
    note: { kind: 'PLAY_NOTE', locator: { noteId: 'n1', span: { start: 2, end: 14 }, sessionId: 's1', date: '2026-12-30', quote: 'sold the ore' } },
    shot: { kind: 'SCREENSHOT', locator: { fileSha256: H('a'), box: { x: 0, y: 0, width: 200, height: 40 }, ocrSpan: { start: 0, end: 8 }, quote: 'Coin: 12' } },
    plainShot: { kind: 'SCREENSHOT', locator: { fileSha256: H('a') } },
    video: { kind: 'VIDEO_SPAN', locator: { fileSha256: H('b'), startMs: 1000, endMs: 5000, frames: [1000, 3000, 5000] } },
    manual: { kind: 'MANUAL_PAGE', locator: { chunkId: 'c1', page: 14, quote: 'dig "twice as fast" in the quarry' } },
    web: { kind: 'WEB_PAGE', locator: { address: 'https://example.test/guide', date: '2026-12-30', quote: 'it never wears out', pageSha256: H('c') } },
    rea: { kind: 'REA_EVIDENCE', locator: { evidenceId: `ev_${H('d')}`, bundleSha256: H('e'), fileSha256: H('f') }, confidence: 'derived', limits: ['One build only.'] },
    telemetry: { kind: 'TELEMETRY', locator: { buildId: 'build-7', logSha256: H('1'), rows: { from: 0, to: 99 } } },
    experiment: { kind: 'EXPERIMENT', locator: { question: 'Does a pick wear out?', steps: ['Dig a hundred times.', 'Look at the pick.'], parts: ['n1', 'v1'] } },
} as const satisfies Record<string, Evidence>;

const held: EvidenceHeld = {
    note: (id) => (id === 'n1' ? NOTE : null),
    file: (sha) => sha === H('a') || sha === H('b'),
    ocrText: (sha) => (sha === H('a') ? 'Coin: 12  Ore: 3' : null),
    framesCut: (sha) => (sha === H('b') ? [0, 1000, 2000, 3000, 4000, 5000] : null),
    chunk: (id) => (id === 'c1' ? { text: MANUAL, page: 14 } : null),
    page: (address, date) => (address === 'https://example.test/guide' && date === '2026-12-30' ? { text: MANUAL, sha256: H('c') } : null),
    bundle: (sha) => (sha === H('e') ? { evidenceIds: [`ev_${H('d')}`], fileSha256s: [H('f')] } : null),
    logRows: (build, sha) => (build === 'build-7' && sha === H('1') ? 100 : null),
    evidence: (id) => ({ n1: items.note, v1: items.video, m1: items.manual, x1: items.experiment })[id] ?? null,
};
const OWN = { ownBuild: true };
const OTHERS = { ownBuild: false };

describe('the eight kinds', () => {
    it('are the specification\'s, and the schema is a union over exactly them', () => {
        expect(EVIDENCE_KINDS).toEqual(['PLAY_NOTE', 'SCREENSHOT', 'VIDEO_SPAN', 'MANUAL_PAGE', 'WEB_PAGE', 'REA_EVIDENCE', 'TELEMETRY', 'EXPERIMENT']);
        expect(new Set(Object.values(items).map((i) => i.kind))).toEqual(new Set(EVIDENCE_KINDS));
        for (const item of Object.values(items)) expect(evidenceSchema.safeParse(item).success).toBe(true);
        expect(evidenceSchema.safeParse({ kind: 'RUMOUR', locator: {} }).success).toBe(false);
    });

    it.each([
        ['a member no locator has', { ...items.note, locator: { ...items.note.locator, frame: 3 } }],
        ['a span that ends before it starts', { ...items.note, locator: { ...items.note.locator, span: { start: 9, end: 2 } } }],
        ['a hash that is not one', { ...items.plainShot, locator: { fileSha256: 'abc' } }],
        ['OCR text with no span to check it at', { kind: 'SCREENSHOT', locator: { fileSha256: H('a'), quote: 'Coin: 12' } }],
        ['a frame outside its span', { ...items.video, locator: { ...items.video.locator, frames: [1000, 6000] } }],
        ['frames out of order', { ...items.video, locator: { ...items.video.locator, frames: [3000, 1000] } }],
        ['a web quote that is a page, not a quote', { ...items.web, locator: { ...items.web.locator, quote: 'x'.repeat(WEB_QUOTE_MAX_CHARS + 1) } }],
        ['a web address that is not https', { ...items.web, locator: { ...items.web.locator, address: 'http://example.test/guide' } }],
        ['a web address with a name and a password in it', { ...items.web, locator: { ...items.web.locator, address: 'https://reader:secret@example.test/guide' } }],
        ['a quote of blanks', { ...items.note, locator: { ...items.note.locator, quote: '   ' } }],
        ['a question of blanks', { ...items.experiment, locator: { ...items.experiment.locator, question: '  ' } }],
        ['an REA id of another shape', { ...items.rea, locator: { ...items.rea.locator, evidenceId: 'ev_123' } }],
        ['a confidence REA does not give', { ...items.rea, confidence: 'certain' }],
        ['a row range that runs backwards', { ...items.telemetry, locator: { ...items.telemetry.locator, rows: { from: 9, to: 2 } } }],
        ['an experiment resting on nothing', { ...items.experiment, locator: { ...items.experiment.locator, parts: [] } }],
        ['an experiment naming a part twice', { ...items.experiment, locator: { ...items.experiment.locator, parts: ['n1', 'n1'] } }],
    ])('refuses %s', (_name, item) => {
        expect(evidenceSchema.safeParse(item).success).toBe(false);
    });
});

describe('a locator is checked again, against what we hold', () => {
    it('every kind holds over its own holdings', () => {
        for (const item of Object.values(items)) expect([item.kind, checkEvidence(item, held, OWN).ok]).toEqual([item.kind, true]);
    });

    it('a manual\'s quote is found as any source\'s is, folded, and answered where it stands in the held text', () => {
        const found = checkEvidence(items.manual, held, OWN);
        expect(found.ok && found.at !== undefined && MANUAL.slice(found.at.start, found.at.end)).toBe('dig “twice as fast” in the quarry');
    });

    it('with nothing held, nothing passes: no kind is taken on its own word', () => {
        for (const item of Object.values(items)) expect([item.kind, checkEvidence(item, {}, OWN).ok]).toEqual([item.kind, false]);
    });

    it.each([
        ['a note we do not hold', { ...items.note, locator: { ...items.note.locator, noteId: 'n9' } }, 'NOTE_NOT_HELD'],
        ['a quote that is not at its span, exactly', { ...items.note, locator: { ...items.note.locator, quote: 'Sold the ore' } }, 'QUOTE_NOT_IN_NOTE'],
        ['a quote that is in the note elsewhere', { ...items.note, locator: { ...items.note.locator, span: { start: 0, end: 12 } } }, 'QUOTE_NOT_IN_NOTE'],
        ['a picture we do not hold', { ...items.plainShot, locator: { fileSha256: H('9') } }, 'FILE_NOT_HELD'],
        ['text that is not in the OCR output there', { ...items.shot, locator: { ...items.shot.locator, quote: 'Coin: 99' } }, 'TEXT_NOT_IN_OCR'],
        ['a video we do not hold', { ...items.video, locator: { ...items.video.locator, fileSha256: H('9') } }, 'FILE_NOT_HELD'],
        ['a frame we did not cut', { ...items.video, locator: { ...items.video.locator, frames: [1000, 2500] } }, 'FRAMES_NOT_CUT'],
        ['a chunk we do not hold', { ...items.manual, locator: { ...items.manual.locator, chunkId: 'c9' } }, 'CHUNK_NOT_HELD'],
        ['another page than the chunk is on', { ...items.manual, locator: { ...items.manual.locator, page: 15 } }, 'PAGE_NUMBER_DIFFERS'],
        ['a quote the manual does not hold', { ...items.manual, locator: { ...items.manual.locator, quote: 'dig three times as fast' } }, 'QUOTE_NOT_FOUND'],
        ['a page we did not fetch that day', { ...items.web, locator: { ...items.web.locator, date: '2026-12-29' } }, 'PAGE_NOT_HELD'],
        ['a page whose hash is another', { ...items.web, locator: { ...items.web.locator, pageSha256: H('0') } }, 'PAGE_CHANGED'],
        ['a quote the page does not hold', { ...items.web, locator: { ...items.web.locator, quote: 'it wears out in a week' } }, 'QUOTE_NOT_FOUND'],
        // 17.2: the author wrote down what a page says; nobody fetched it, so no check can pass it.
        ['a page nobody fetched', { ...items.web, locator: { ...items.web.locator, pageSha256: null } }, 'PAGE_NOT_CHECKED'],
        ['a bundle we do not hold', { ...items.rea, locator: { ...items.rea.locator, bundleSha256: H('0') } }, 'BUNDLE_NOT_HELD'],
        ['an id the bundle does not hold', { ...items.rea, locator: { ...items.rea.locator, evidenceId: `ev_${H('0')}` } }, 'EVIDENCE_NOT_IN_BUNDLE'],
        ['a file the bundle is not about', { ...items.rea, locator: { ...items.rea.locator, fileSha256: H('0') } }, 'FILE_NOT_IN_BUNDLE'],
        ['a log we do not hold', { ...items.telemetry, locator: { ...items.telemetry.locator, buildId: 'build-8' } }, 'LOG_NOT_HELD'],
        ['rows past the log\'s end', { ...items.telemetry, locator: { ...items.telemetry.locator, rows: { from: 0, to: 100 } } }, 'ROWS_NOT_HELD'],
    ] as const)('%s', (_name, item, reason) => {
        expect(evidenceSchema.safeParse(item).success).toBe(true);
        expect(checkEvidence(item as Evidence, held, OWN)).toEqual({ ok: false, reason });
    });

    it('telemetry counts for the author\'s own builds only, whatever is held', () => {
        expect(checkEvidence(items.telemetry, held, OTHERS)).toEqual({ ok: false, reason: 'TELEMETRY_NOT_OWN_BUILD' });
    });

    it('an experiment is as good as each part: a missing one, one of a kind it may not rest on, and one that fails its own check are each named', () => {
        expect(EXPERIMENT_PART_KINDS).toEqual(['PLAY_NOTE', 'SCREENSHOT', 'VIDEO_SPAN']);
        const on = (parts: string[]): Evidence => ({ ...items.experiment, locator: { ...items.experiment.locator, parts } });
        expect(checkEvidence(on(['n1', 'gone']), held, OWN)).toEqual({ ok: false, reason: 'PART_NOT_HELD', part: { id: 'gone', reason: 'PART_NOT_HELD' } });
        expect(checkEvidence(on(['m1']), held, OWN)).toEqual({ ok: false, reason: 'PART_KIND_NOT_ALLOWED', part: { id: 'm1', reason: 'PART_KIND_NOT_ALLOWED' } });
        expect(checkEvidence(on(['x1']), held, OWN)).toMatchObject({ ok: false, reason: 'PART_KIND_NOT_ALLOWED' });
        const noVideo: EvidenceHeld = { ...held, framesCut: () => null };
        expect(checkEvidence(on(['n1', 'v1']), noVideo, OWN)).toEqual({ ok: false, reason: 'PART_REFUSED', part: { id: 'v1', reason: 'FRAMES_NOT_CUT' } });
    });

    it('every refusal is a code of the closed list', () => {
        expect(new Set(EVIDENCE_REFUSALS).size).toBe(EVIDENCE_REFUSALS.length);
        for (const code of EVIDENCE_REFUSALS) expect(code).toMatch(/^[A-Z]+(?:_[A-Z]+)*$/);
    });
});

describe('a claim', () => {
    it('is observed, worked out, or of an intent nobody stated', () => {
        expect(CLAIM_STATUSES).toEqual(['OBSERVED', 'WORKED_OUT', 'INTENT_UNKNOWN']);
    });

    it('needs evidence for what it says it has: one piece to have observed, several to have worked something out, none to not know', () => {
        const claim = (status: string, cites: string[]) => claimSchema.safeParse({ status, cites }).success;
        expect([claim('OBSERVED', []), claim('OBSERVED', ['n1'])]).toEqual([false, true]);
        expect([claim('WORKED_OUT', ['n1']), claim('WORKED_OUT', ['n1', 'v1'])]).toEqual([false, true]);
        expect(claim('INTENT_UNKNOWN', [])).toBe(true);
        expect(claim('OBSERVED', ['n1', 'n1'])).toBe(false);
        expect(claim('PROVED', ['n1'])).toBe(false);
    });

    it('a number carries its unit, its sample count, the game\'s version and the platform, or it is no number', () => {
        const whole = { value: 6.5, unit: 'coins a dig', samples: 20, gameVersion: '1.4.2', platform: 'PC' };
        expect(gameNumberSchema.safeParse(whole).success).toBe(true);
        for (const member of ['unit', 'samples', 'gameVersion', 'platform'] as const) {
            const rest = Object.fromEntries(Object.entries(whole).filter(([key]) => key !== member));
            expect([member, gameNumberSchema.safeParse(rest).success]).toEqual([member, false]);
        }
        // Blanks are no unit, no version and no platform.
        for (const member of ['unit', 'gameVersion', 'platform'] as const) expect([member, gameNumberSchema.safeParse({ ...whole, [member]: '  ' }).success]).toEqual([member, false]);
        expect(gameNumberSchema.safeParse({ ...whole, samples: 0 }).success).toBe(false);
        expect(gameNumberSchema.safeParse({ ...whole, value: Number.POSITIVE_INFINITY }).success).toBe(false);
        expect(claimSchema.safeParse({ status: 'OBSERVED', cites: ['n1'], number: whole }).success).toBe(true);
        expect(claimSchema.safeParse({ status: 'OBSERVED', cites: ['n1'], number: { value: 6.5 } }).success).toBe(false);
    });

    it('shows how many different kinds of evidence stand behind it, as a count', () => {
        expect(evidenceKindsBehind([items.note, items.note, items.video, items.manual])).toBe(3);
        expect(evidenceKindsBehind([])).toBe(0);
    });
});
