/** The licences an asset may come under (14.1): the committed rows, what they allow, and a file that would not load. */
import raw from '@/lib/game/asset/licences.json';
import { LICENCES, licencesFileSchema, licenceTable, OWN_WORK, type Licence } from '@/lib/game/asset/licences';

const planted = (over: Partial<Licence>): Licence => ({ ...(raw.licences.find((l) => l.code === 'cc0-1.0') as Licence), code: 'planted-1.0', name: 'The Planted Licence', spdxId: null, reviewedAt: null, reviewedBy: null, ...over });
const withRow = (row: Licence) => licenceTable({ ...raw, licences: [...raw.licences, row] });

describe('what a row allows', () => {
    it.each([
        ['outside the EU', { euAllowed: false }, 'NOT_IN_THE_EU'],
        ['not for a game that is sold', { commercialUse: false }, 'NOT_COMMERCIAL'],
        ['neither: the EU is said first', { euAllowed: false, commercialUse: false }, 'NOT_IN_THE_EU'],
    ])('a planted licence %s is refused by its name', (_what, over, because) => {
        expect(withRow(planted(over)).standing('planted-1.0')).toEqual({ standing: 'REFUSED', code: 'planted-1.0', name: 'The Planted Licence', reviewed: false, because });
    });

    it('a planted licence for both is allowed; none, and one with no row, are unknown', () => {
        expect(withRow(planted({ reviewedAt: '2026-12-29', reviewedBy: 'the owner' })).standing('planted-1.0')).toEqual({ standing: 'ALLOWED', code: 'planted-1.0', name: 'The Planted Licence', reviewed: true, shareAlike: false });
        expect([LICENCES.standing(null), LICENCES.standing('planted-1.0'), LICENCES.standing('CC-BY-4.0')]).toEqual([
            { standing: 'UNKNOWN', code: null },
            { standing: 'UNKNOWN', code: 'planted-1.0' },
            { standing: 'UNKNOWN', code: 'CC-BY-4.0' },
        ]);
    });

    it('a share-alike licence is allowed and says so; one that also takes no money for it, or leaves the EU out, stays refused', () => {
        expect(['cc-by-sa-4.0', 'cc-by-sa-3.0'].map((c) => LICENCES.standing(c))).toEqual([
            { standing: 'ALLOWED', code: 'cc-by-sa-4.0', name: 'Creative Commons Attribution-ShareAlike 4.0', reviewed: false, shareAlike: true },
            { standing: 'ALLOWED', code: 'cc-by-sa-3.0', name: 'Creative Commons Attribution-ShareAlike 3.0', reviewed: false, shareAlike: true },
        ]);
        expect(LICENCES.rows.filter((l) => l.shareAlike).map((l) => l.code)).toEqual(['cc-by-sa-4.0', 'cc-by-sa-3.0']);
        expect(withRow(planted({ shareAlike: true, commercialUse: false })).standing('planted-1.0')).toMatchObject({ standing: 'REFUSED', because: 'NOT_COMMERCIAL' });
        expect(withRow(planted({ shareAlike: true, euAllowed: false })).standing('planted-1.0')).toMatchObject({ standing: 'REFUSED', because: 'NOT_IN_THE_EU' });
    });

    it('a licence that forbids changes has no row, so nothing under it is approved', () => {
        expect(['cc-by-nd-4.0', 'cc-by-nd-3.0', 'cc-by-nc-nd-4.0'].map((c) => LICENCES.standing(c).standing)).toEqual(['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
    });

    it('of the committed rows: the model that leaves the EU out, and the one for no money', () => {
        const refused = LICENCES.rows.map((l) => LICENCES.standing(l.code)).filter((s) => s.standing === 'REFUSED');
        expect(refused.map((s) => [s.code, 'because' in s && s.because])).toEqual([['cc-by-nc-4.0', 'NOT_COMMERCIAL'], ['tencent-hunyuan3d-2.1', 'NOT_IN_THE_EU']]);
    });
});

describe('the file', () => {
    const problems = (row: Licence): string[] => {
        const read = licencesFileSchema.safeParse({ ...raw, licences: [...raw.licences, row] });
        return read.success ? [] : read.error.issues.map((i) => i.message);
    };

    it('does not load with a row that names no text, no day, no way to give credit, or half a review', () => {
        expect(problems(planted({}))).toEqual([]);
        expect(problems(planted({ sourceUrl: null, readOn: null }))).toHaveLength(1);
        expect(problems(planted({ readOn: null }))).toHaveLength(1);
        expect(problems(planted({ attribution: { required: true, how: null } }))).toHaveLength(1);
        expect(problems(planted({ reviewedAt: '2026-12-29' }))).toHaveLength(1);
        expect(problems(planted({ usageLimit: { measure: 'REVENUE_A_YEAR', limit: 1_000_000, currency: null, note: 'Above it, ask.' } }))).toHaveLength(1);
        expect(problems(planted({ code: 'mit' }))).toHaveLength(1);
        expect(problems(planted({ spdxId: 'MIT' }))).toHaveLength(1);
        expect(problems(planted({ sourceUrl: 'http://example.com/licence' })).length).toBeGreaterThan(0);
        expect(problems({ ...planted({}), badge: 'free!' } as Licence).length).toBeGreaterThan(0);
    });

    it('says what may be done, and never what the author owns', () => {
        const words = JSON.stringify(raw).toLowerCase();
        expect(words).not.toMatch(/you own|your copyright|own the copyright/);
        expect(LICENCES.find(OWN_WORK)).toMatchObject({ euAllowed: true, commercialUse: true, sourceUrl: null });
    });
});
