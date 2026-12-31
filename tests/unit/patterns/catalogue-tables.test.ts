/**
 * The alias and figure tables (Phase 8.2; D62, D111): their schemas, the rules `reviewedTableProblems` holds them to,
 * and the lookup a catalogue reading is given, which refuses until the owner has reviewed both tables.
 */
import { LAUNCH_RECORD_OWNER } from '@/lib/launch/owner';
import { catalogueEntityLookup, catalogueLookupEntries, catalogueTablesRefusal, tableWorkOf } from '@/lib/patterns/dissect/catalogue-lookup';
import { identityKeysOf } from '@/lib/patterns/dissect/identity';
import { locatorPassage, parseReviewedTables, RAW_REVIEWED_TABLES, reviewedTableProblems, tableContentHash, tableReview, tableNameKey, TABLES, type ReviewedTables } from '@/lib/patterns/relations';

type Raw = Record<string, Record<string, unknown> & { rows: Array<Record<string, unknown>> }>;
const rawCopy = (): Raw => JSON.parse(JSON.stringify(RAW_REVIEWED_TABLES)) as Raw;

function parsed(raw: Raw): ReviewedTables {
    const { tables, problems } = parseReviewedTables(raw as never);
    if (tables === null) throw new Error(problems.join('; '));
    return tables;
}

/** The problems of the planted copy that name the catalogue's two tables. */
function catalogueProblems(raw: Raw): string[] {
    return reviewedTableProblems(parsed(raw)).filter((p) => p.startsWith('aliases') || p.startsWith('figures'));
}

function reviewed(raw: Raw, ...names: Array<'aliases' | 'figures'>): ReviewedTables {
    for (const n of names) {
        const t = raw[n];
        Object.assign(t, { reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: tableContentHash(t as never) });
    }
    return parsed(raw);
}

describe('the committed alias and figure tables', () => {
    it('parse and break no rule', () => {
        expect(reviewedTableProblems(TABLES).filter((p) => p.startsWith('aliases') || p.startsWith('figures'))).toEqual([]);
    });

    it('are committed reviewed by the owner (D111, 2026-12-31), so a catalogue reading may mount them', () => {
        expect(catalogueTablesRefusal()).toEqual([]);
        for (const name of ['aliases', 'figures'] as const) {
            expect(tableReview(name)).toMatchObject({ reviewed: true, stale: false, reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER });
        }
        expect(catalogueEntityLookup('COMMEDIA').ok).toBe(true);
    });

    it('name every figure in both works, Tiresias as each translation spells him', () => {
        const tiresias = TABLES.figures.rows.find((r) => r.figure === 'tiresias');
        expect(tiresias?.members).toEqual([
            { translation: 'COMMEDIA', name: 'Tiresias' },
            { translation: 'ODYSSEY', name: 'Teiresias' },
        ]);
        for (const r of TABLES.figures.rows) expect(new Set(r.members.map((m) => m.translation))).toEqual(new Set(['COMMEDIA', 'ODYSSEY']));
    });
});

describe('the rules the alias table is held to', () => {
    it.each<[string, (r: Raw) => void, RegExp]>([
        ['an unknown work', (r) => (r.aliases.rows[0].translation = 'ILIAD'), /aliases: rows\.0\.translation/],
        ['an empty alias list', (r) => (r.aliases.rows[0].aliases = []), /aliases: rows\.0\.aliases/],
        ['an empty alias', (r) => (r.aliases.rows[0].aliases = ['']), /aliases: rows\.0\.aliases\.0/],
    ])('a row with %s does not parse', (_, plant, pattern) => {
        const raw = rawCopy();
        plant(raw);
        expect(parseReviewedTables(raw as never).problems.join('\n')).toMatch(pattern);
    });

    it.each<[string, (r: Raw) => void, string]>([
        ['an alias that is the row’s own name, in another case', (r) => (r.aliases.rows[0].aliases = ['LUCIFER']), 'aliases: COMMEDIA Lucifer: the alias LUCIFER is the row\'s own name'],
        ['an alias listed twice', (r) => (r.aliases.rows[0].aliases = ['Beelzebub', 'beelzebub']), 'aliases: COMMEDIA Lucifer: the alias beelzebub is listed twice'],
        ['a name of a work in two rows', (r) => r.aliases.rows.push({ ...r.aliases.rows[0], name: 'Satan' }), 'aliases: COMMEDIA Satan: beelzebub is also in another row of COMMEDIA'],
        ['a name with no letter', (r) => (r.aliases.rows[1].aliases = ['…']), 'aliases: ODYSSEY Irus: a name with no letter or digit'],
        ['a reason that cites no passage', (r) => (r.aliases.rows[1].reason = 'Butler gives him two names.'), 'aliases: ODYSSEY Irus: its reason cites no passage (cite one as passageLocator writes it: Inf. 26.56, Butler XI ¶48)'],
        ['a citation in another form', (r) => (r.aliases.rows[1].reason = 'Butler XVIII ¶1, and Book XVIII, paragraph 4.'), 'aliases: ODYSSEY Irus: its reason cites Book XVIII, paragraph 4, which is not written as passageLocator writes a passage (Purg. 3.100–102, Butler X ¶43–45)'],
        ['a place the work does not have', (r) => (r.aliases.rows[1].reason = 'Butler XVIII ¶99.'), 'aliases: ODYSSEY Irus: Butler XVIII ¶99'],
        ['a citation of the other work', (r) => (r.aliases.rows[1].reason = 'Butler XVIII ¶1; compare Inf. 26.56.'), 'aliases: ODYSSEY Irus: its reason cites the Commedia, which the row is not about'],
    ])('refuses %s', (_, plant, expected) => {
        const raw = rawCopy();
        plant(raw);
        expect(catalogueProblems(raw).some((p) => p.startsWith(expected))).toBe(true);
    });
});

describe('the rules the figure table is held to', () => {
    it('a figure with one member does not parse', () => {
        const raw = rawCopy();
        raw.figures.rows[0].members = [{ translation: 'COMMEDIA', name: 'Ulysses' }];
        expect(parseReviewedTables(raw as never).problems.join('\n')).toMatch(/figures: rows\.0\.members/);
    });

    it.each<[string, (r: Raw) => void, string]>([
        ['a second row for a figure', (r) => r.figures.rows.push({ ...r.figures.rows[0], members: [{ translation: 'COMMEDIA', name: 'Statius' }, { translation: 'ODYSSEY', name: 'Mentor' }] }), 'figures: ulysses: a second row for the figure'],
        ['a member twice', (r) => (r.figures.rows[0].members = [{ translation: 'COMMEDIA', name: 'Ulysses' }, { translation: 'COMMEDIA', name: 'ulysses' }]), 'figures: ulysses: COMMEDIA ulysses is a member twice'],
        ['a member of another figure', (r) => (r.figures.rows[1].members = [{ translation: 'COMMEDIA', name: 'Diomed' }, { translation: 'ODYSSEY', name: 'Ulysses' }]), 'figures: diomed: ODYSSEY Ulysses is a member of another figure'],
        ['a reason that cites no passage of a member’s work', (r) => (r.figures.rows[0].reason = 'The speaker in the flame (Inf. 26.56).'), 'figures: ulysses: its reason cites no passage of the Odyssey, where a member is named'],
    ])('refuses %s', (_, plant, expected) => {
        const raw = rawCopy();
        plant(raw);
        expect(catalogueProblems(raw)).toContain(expected);
    });
});

describe('locatorPassage and tableNameKey', () => {
    it('read a locator back into the passage passageLocator wrote', () => {
        expect(locatorPassage('Inf. 26.91–96')).toEqual({ work: 'COMMEDIA', cantica: 'INFERNO', canto: 26, lines: [91, 96] });
        expect(locatorPassage('Butler XVIII ¶1')).toEqual({ work: 'ODYSSEY', book: 18, paragraphs: [1, 1] });
        expect(locatorPassage('Butler XIV ¶3-5')).toEqual({ work: 'ODYSSEY', book: 14, paragraphs: [3, 5] });
        expect(() => locatorPassage('Book 3')).toThrow(/not a passage locator/);
    });

    it('fold case, accents and spacing', () => {
        expect(tableNameKey('  Teirésias ')).toBe('teiresias');
        expect(tableNameKey('Pallas  Minerva')).toBe('pallas minerva');
    });
});

describe('the catalogue lookup (D111)', () => {
    it('refuses while either table is unreviewed, and names only the one still waiting', () => {
        const raw = rawCopy();
        Object.assign(raw.figures, { reviewedAt: null, reviewedBy: null, reviewedHash: null });
        const reasons = catalogueTablesRefusal(reviewed(raw, 'aliases'));
        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toMatch(/^figures: not reviewed/);
    });

    it('refuses a review of other content (stale)', () => {
        const raw = rawCopy();
        const tables = reviewed(raw, 'aliases', 'figures');
        const edited = rawCopy();
        Object.assign(edited.aliases, { reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: tables.aliases.reviewedHash });
        Object.assign(edited.figures, { reviewedAt: '2026-12-31', reviewedBy: LAUNCH_RECORD_OWNER, reviewedHash: tables.figures.reviewedHash });
        edited.aliases.rows[0].reason = `${String(edited.aliases.rows[0].reason)} `;
        expect(catalogueTablesRefusal(parsed(edited))[0]).toMatch(/^aliases: its review is of other content \(stale\)/);
    });

    it('once both are reviewed, gives each work its own aliases and figures, a cantica the Commedia’s', () => {
        const tables = reviewed(rawCopy(), 'aliases', 'figures');
        expect(tableWorkOf('INFERNO')).toBe('COMMEDIA');
        const commedia = catalogueEntityLookup('INFERNO', tables);
        const odyssey = catalogueEntityLookup('ODYSSEY', tables);
        if (!commedia.ok || !odyssey.ok) throw new Error('refused');
        expect(commedia.lookup.aliasesOf('Beelzebub')).toEqual(['Lucifer']);
        expect(commedia.lookup.aliasesOf('Irus')).toEqual([]);
        expect(odyssey.lookup.aliasesOf('Irus')).toEqual(['Arnaeus']);
        expect(commedia.lookup.figureOf('Tiresias')).toBe('tiresias');
        expect(odyssey.lookup.figureOf('Teiresias')).toBe('tiresias');
        expect(odyssey.lookup.figureOf('Tiresias')).toBeNull();
        expect(identityKeysOf('Teiresias', odyssey.lookup)).toEqual(['figure:tiresias', 'name:teiresias']);
    });

    it('an alias row whose name a figure member holds carries that figure, so figureOf reads one entry', () => {
        const raw = rawCopy();
        raw.aliases.rows.push({ translation: 'ODYSSEY', name: 'Teiresias', aliases: ['the Theban seer'], reason: 'Butler X ¶41.' });
        const tables = reviewed(raw, 'aliases', 'figures');
        expect(catalogueLookupEntries('ODYSSEY', tables).filter((e) => e.name === 'Teiresias')).toEqual([{ name: 'Teiresias', aliases: ['the Theban seer'], figure: 'tiresias' }]);
        const odyssey = catalogueEntityLookup('ODYSSEY', tables);
        if (!odyssey.ok) throw new Error('refused');
        expect(odyssey.lookup.figureOf('the Theban seer')).toBe('tiresias');
    });
});

describe('the catalogue’s narrator (D90)', () => {
    it('is Dante for the Commedia and each cantica, and none for the Odyssey', () => {
        const { catalogueNarrator } = jest.requireActual<typeof import('@/lib/patterns/dissect/catalogue-lookup')>('@/lib/patterns/dissect/catalogue-lookup');
        for (const w of ['COMMEDIA', 'INFERNO', 'PURGATORIO', 'PARADISO'] as const) {
            expect(catalogueNarrator(w)).toEqual({ seed: [{ key: 'e.dante', kind: 'CHARACTER', name: 'Dante' }], narratorKey: 'e.dante' });
        }
        expect(catalogueNarrator('ODYSSEY')).toEqual({ seed: undefined, narratorKey: null });
    });
});
