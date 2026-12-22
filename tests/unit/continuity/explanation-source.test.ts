/**
 * Where an explained fact comes from (reasoning roadmap I4.H): every fact kind maps to its source, a missing row reads
 * UNKNOWN (never a guess), and a scene in Recently deleted is named but not linked.
 */
import { explanationSourceOf } from '@/app-layer/repositories/continuity.repository';

const none = { element: null, relation: null, source: null, scene: null };

it('maps each kind of fact to its source', () => {
    expect(explanationSourceOf({ ...none, sourceKind: 'BIBLE_VERSION', element: { id: 'el_1', name: 'Ada' } })).toEqual({ kind: 'ELEMENT', elementId: 'el_1', name: 'Ada' });
    expect(explanationSourceOf({ ...none, sourceKind: 'RELATION_VERSION', relation: { fromElementId: 'el_1', from: { name: 'Ada' }, to: { name: 'Bram' } } })).toEqual({
        kind: 'RELATION',
        elementId: 'el_1',
        fromName: 'Ada',
        toName: 'Bram',
    });
    expect(explanationSourceOf({ ...none, sourceKind: 'SOURCE_CHUNK', source: { filename: 'a.txt', library: { scope: 'BOOK' } } })).toEqual({ kind: 'SOURCE', filename: 'a.txt', series: false });
    expect(explanationSourceOf({ ...none, sourceKind: 'SOURCE_CHUNK', source: { filename: 'b.txt', library: { scope: 'SERIES' } } })).toEqual({ kind: 'SOURCE', filename: 'b.txt', series: true });
    expect(explanationSourceOf({ ...none, sourceKind: 'SCENE_TEXT', scene: { id: 'sc_1', title: 'The well', deletedAt: null } })).toEqual({ kind: 'SCENE', sceneId: 'sc_1', title: 'The well' });
    expect(explanationSourceOf({ ...none, sourceKind: 'AUTHOR_RESOLUTION' })).toEqual({ kind: 'RESOLUTION' });
});

it('names a scene in Recently deleted without linking it', () => {
    expect(explanationSourceOf({ ...none, sourceKind: 'SCENE_TEXT', scene: { id: 'sc_1', title: null, deletedAt: new Date() } })).toEqual({ kind: 'SCENE', sceneId: null, title: null });
});

it('reads a source whose row is gone, or a kind it does not know, as UNKNOWN', () => {
    for (const sourceKind of ['BIBLE_VERSION', 'RELATION_VERSION', 'SOURCE_CHUNK', 'SCENE_TEXT', 'SOMETHING_NEW']) {
        expect(explanationSourceOf({ ...none, sourceKind })).toEqual({ kind: 'UNKNOWN' });
    }
});
