/**
 * ENTITY IDENTITY, RESOLVED BY CODE (Phase 8.1; rules 1 and 4, D90). A call's declared entity is minted a key of its
 * own, and one whose identity meets any other's is UNRESOLVED for review, never merged on a name; an author's own work
 * gets opaque keys; a shown tag resolves to its key; recency follows what a call bound; and a unit names an entity by
 * its name, an alias or, for the narrator code marked, a first-person pronoun.
 */
import {
    NO_ENTITY_LOOKUP,
    emptyRegistry,
    entityNamedAt,
    identityKeysOf,
    lookupFromEntries,
    nameSlugEntityKeys,
    opaqueEntityKeys,
    resolveCallEntities,
    seedRegistry,
    type EntityKeyMinter,
    type EntityRegistry,
} from '@/lib/patterns/dissect/identity';
import { indexUnit } from '@/lib/patterns/dissect/unit-text';
import { WORK_KEY_PATTERN } from '@/lib/patterns/input-shape';

const lookup = lookupFromEntries([
    { name: 'Laertes’ son', aliases: ['the wanderer', 'the stranger'], figure: 'f.wanderer' },
    { name: 'Ajax', aliases: ['Ajax the greater'], figure: 'f.ajax-1' },
    { name: 'Ajax', aliases: ['Ajax the lesser'], figure: 'f.ajax-2' },
    { name: 'Penelope', figure: 'f.penelope' },
]);

const declare = (registry: EntityRegistry, declared: { tag: string; name: string; kind?: 'CHARACTER' | 'SETTING' }[], mint: EntityKeyMinter = opaqueEntityKeys, shown: { tag: string; key: string }[] = []) =>
    resolveCallEntities(
        registry,
        { shown, declared: declared.map((d) => ({ tag: d.tag, name: d.name, kind: d.kind ?? 'CHARACTER' })), boundTags: [...shown.map((s) => s.tag), ...declared.map((d) => d.tag)] },
        lookup,
        mint,
    );

describe('identity keys', () => {
    it('the name key of the name and of each reviewed alias, and the figure, sorted and without repeats', () => {
        expect(identityKeysOf('Penelope', lookup)).toEqual(['figure:f.penelope', 'name:penelope']);
        // A trailing apostrophe is no part of a word, as the bible's name key reads it.
        expect(identityKeysOf('The Wanderer', lookup)).toEqual(['figure:f.wanderer', 'name:laertes son', 'name:stranger', 'name:wanderer']);
        expect(identityKeysOf('Somebody', NO_ENTITY_LOOKUP)).toEqual(['name:somebody']);
    });

    it('a lookup gives an entry\'s other names both ways, the union for a shared name, and a figure only when it is one', () => {
        expect([...lookup.aliasesOf('the stranger')].sort()).toEqual(['Laertes’ son', 'the wanderer']);
        expect([...lookup.aliasesOf('Ajax')].sort()).toEqual(['Ajax the greater', 'Ajax the lesser']);
        expect(lookup.figureOf('Ajax')).toBeNull();
        expect(lookup.figureOf('Ajax the lesser')).toBe('f.ajax-2');
        expect(lookup.figureOf('nobody')).toBeNull();
    });
});

describe('the registry', () => {
    it('is seeded in order, each entity with its identity', () => {
        const r = seedRegistry([{ key: 'e.penelope', kind: 'CHARACTER', name: 'Penelope' }, { key: 'e.ithaca', kind: 'SETTING', name: 'Ithaca' }], lookup);
        expect(r.entities.map((e) => [e.key, e.origin, e.unresolved, e.lastSeen])).toEqual([
            ['e.penelope', 'SEEDED', null, 0],
            ['e.ithaca', 'SEEDED', null, 0],
        ]);
        expect(r.entities[0].identity).toEqual(['figure:f.penelope', 'name:penelope']);
    });

    it('refuses a bad seed by code: a malformed or repeated key, a kind that is no role kind, a name with no name key', () => {
        expect(() => seedRegistry([{ key: 'bad key', kind: 'CHARACTER', name: 'X' }], lookup)).toThrow('DISSECT_SEED_BAD_KEY');
        expect(() => seedRegistry([{ key: 'e.a', kind: 'CHARACTER', name: 'X' }, { key: 'e.a', kind: 'CHARACTER', name: 'Y' }], lookup)).toThrow('DISSECT_SEED_DUPLICATE_KEY');
        expect(() => seedRegistry([{ key: 'e.a', kind: 'PREMISE' as 'CHARACTER', name: 'X' }], lookup)).toThrow('DISSECT_SEED_BAD_KIND');
        expect(() => seedRegistry([{ key: 'e.a', kind: 'CHARACTER', name: 'the' }], lookup)).toThrow('DISSECT_SEED_BAD_NAME');
    });
});

describe('resolution', () => {
    it('a new entity is minted an opaque key, the same whatever its name (rule 4)', () => {
        const a = declare(emptyRegistry(), [{ tag: 'N1', name: 'Zubov the ferryman' }]);
        const b = declare(emptyRegistry(), [{ tag: 'N1', name: 'Someone else entirely' }]);
        expect(a.resolved.created).toEqual(['e1']);
        expect(b.resolved.created).toEqual(['e1']);
        expect(a.resolved.refOf.get('N1')).toBe('e1');
        expect(a.registry.entities[0]).toMatchObject({ key: 'e1', origin: 'DECLARED', name: 'Zubov the ferryman', unresolved: null });
        // The ordinal moves on, and a key a seed holds is passed over.
        const seeded = seedRegistry([{ key: 'e2', kind: 'CHARACTER', name: 'Seeded' }], lookup);
        const c = declare(declare(seeded, [{ tag: 'N1', name: 'First' }]).registry, [{ tag: 'N1', name: 'Second' }]);
        expect(c.registry.entities.map((e) => e.key)).toEqual(['e2', 'e1', 'e3']);
    });

    it('a name that collides, wherever its counterpart came from, is minted UNRESOLVED and never merged', () => {
        const seeded = seedRegistry([{ key: 'e.penelope', kind: 'CHARACTER', name: 'Penelope' }], lookup);
        // A seed (and a shown entity: the seed is shown here).
        const shown = declare(seeded, [{ tag: 'N1', name: 'Penelope' }], opaqueEntityKeys, [{ tag: 'E1', key: 'e.penelope' }]);
        expect(shown.resolved.unresolved).toEqual(['e1']);
        expect(shown.registry.entities.find((e) => e.key === 'e1')?.unresolved).toEqual({ collidesWith: ['e.penelope'] });
        expect(shown.resolved.refOf.get('N1')).toBe('e1');
        // An earlier call's entity, by a reviewed alias of its name.
        const first = declare(emptyRegistry(), [{ tag: 'N1', name: 'the stranger' }]);
        const second = declare(first.registry, [{ tag: 'N1', name: 'the wanderer' }]);
        expect(second.registry.entities.find((e) => e.key === 'e2')?.unresolved).toEqual({ collidesWith: ['e1'] });
        // By the figure alone: two names the figures table makes one figure.
        const byFigure = lookupFromEntries([{ name: 'Odysseus', figure: 'f.one' }, { name: 'Ulysses', figure: 'f.one' }]);
        const f1 = resolveCallEntities(emptyRegistry(), { shown: [], declared: [{ tag: 'N1', name: 'Odysseus', kind: 'CHARACTER' }], boundTags: ['N1'] }, byFigure, opaqueEntityKeys);
        const f2 = resolveCallEntities(f1.registry, { shown: [], declared: [{ tag: 'N1', name: 'Ulysses', kind: 'CHARACTER' }], boundTags: ['N1'] }, byFigure, opaqueEntityKeys);
        expect(f2.resolved.unresolved).toEqual(['e2']);
        // A second N of the same call.
        const twice = declare(emptyRegistry(), [{ tag: 'N1', name: 'Ajax' }, { tag: 'N2', name: 'Ajax' }]);
        expect(twice.resolved.created).toEqual(['e1', 'e2']);
        expect(twice.resolved.unresolved).toEqual(['e2']);
        expect(twice.registry.entities[1].unresolved).toEqual({ collidesWith: ['e1'] });
        // Never merged: every declared tag has a key of its own.
        expect(new Set(twice.resolved.refOf.values()).size).toBe(2);
    });

    it('a shown tag resolves to its key, and recency moves only for what the call bound or declared', () => {
        const r = seedRegistry(
            [
                { key: 'e.a', kind: 'CHARACTER', name: 'Arete' },
                { key: 'e.b', kind: 'CHARACTER', name: 'Bion' },
            ],
            lookup,
        );
        const out = resolveCallEntities(r, { shown: [{ tag: 'E1', key: 'e.a' }, { tag: 'E2', key: 'e.b' }], declared: [{ tag: 'N1', name: 'Cleon', kind: 'CHARACTER' }], boundTags: ['E2', 'N1', 'E9'] }, lookup, opaqueEntityKeys);
        expect(out.resolved.refOf.get('E1')).toBe('e.a');
        expect(out.resolved.refOf.get('E2')).toBe('e.b');
        expect(out.registry.seq).toBe(1);
        expect(Object.fromEntries(out.registry.entities.map((e) => [e.key, e.lastSeen]))).toEqual({ 'e.a': 0, 'e.b': 1, e1: 1 });
        // The registry handed in is unchanged.
        expect(r.entities.map((e) => e.lastSeen)).toEqual([0, 0]);
        // A call that binds and declares nothing gives out no tick.
        expect(resolveCallEntities(out.registry, { shown: [], declared: [], boundTags: [] }, lookup, opaqueEntityKeys).registry.seq).toBe(1);
    });

    it('every minted key fits the input shape\'s key pattern; a catalogue work\'s keys are slugs, numbered when taken', () => {
        const one = declare(emptyRegistry(), [{ tag: 'N1', name: 'Pier della Vigna' }, { tag: 'N2', name: 'Manfrèd' }, { tag: 'N3', name: 'Ὀδυσσεύς' }, { tag: 'N4', name: 'Pier della Vigna' }], nameSlugEntityKeys);
        expect(one.resolved.created).toEqual(['e.pier-della-vigna', 'e.manfred', 'e.3', 'e.pier-della-vigna-2']);
        for (const k of one.resolved.created) expect(WORK_KEY_PATTERN.test(k)).toBe(true);
        const long = declare(emptyRegistry(), [{ tag: 'N1', name: 'w'.repeat(300) }], nameSlugEntityKeys);
        expect(WORK_KEY_PATTERN.test(long.resolved.created[0])).toBe(true);
        expect(() => resolveCallEntities(emptyRegistry(), { shown: [], declared: [{ tag: 'N1', name: 'x', kind: 'CHARACTER' }], boundTags: [] }, lookup, () => 'not a key')).toThrow('DISSECT_MINTED_KEY_INVALID');
    });
});

describe('named in a unit (D90)', () => {
    const unit = indexUnit({ key: 'u1', text: 'The stranger sat down. Later I spoke to Penelope.' }, { kind: 'CHARACTER', first: 0 });

    it('by its name or a reviewed alias, at the first place either occurs', () => {
        // "The stranger": the alias's article is dropped, so it is named at its second word.
        expect(entityNamedAt(unit, { name: 'Laertes’ son' }, lookup)).toBe(1);
        expect(entityNamedAt(unit, { name: 'Laertes’ son' }, NO_ENTITY_LOOKUP)).toBeNull();
        expect(entityNamedAt(unit, { name: 'Penelope' }, lookup)).toBe(8);
    });

    it('the narrator code marked is named by a first-person pronoun, and no other entity is', () => {
        expect(entityNamedAt(unit, { name: 'Dante' }, lookup, true)).toBe(5);
        expect(entityNamedAt(unit, { name: 'Dante' }, lookup, false)).toBeNull();
        const thirdPerson = indexUnit({ key: 'u2', text: 'He sat down and spoke to them.' }, { kind: 'CHARACTER', first: 0 });
        expect(entityNamedAt(thirdPerson, { name: 'Dante' }, lookup, true)).toBeNull();
    });
});
