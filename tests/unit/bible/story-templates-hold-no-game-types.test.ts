/**
 * NO STORY TEMPLATE HOLDS A GAME FIELD (12.3, 12.4, D74): not a `number`, not a `condition`, not the player-text mark, not a spec's tag key, on an
 * entry's fields or on a relation's. They came for games; a book's templates, and so its prompts, exports and records, are
 * what they were. A template of a kind a book holds that gains one of them fails here.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BOOK_KINDS, type BibleKind } from '@/lib/bible/kinds';
import { getTemplate } from '@/lib/bible/templates';

const fieldsOf = (kind: BibleKind) => {
    const t = getTemplate(kind);
    return [...t.fields, ...t.relationTypes.flatMap((r) => r.fields)];
};

it.each(BOOK_KINDS.map((k) => [k]))('%s holds no figure, no condition, no player text and no tag key', (kind) => {
    const fields = fieldsOf(kind);
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.filter((f) => f.type === 'number' || f.type === 'condition' || 'playerText' in f || 'tagKey' in f).map((f) => f.key)).toEqual([]);
});

it('and none of the files says any of them, parsed or not', () => {
    const dir = path.resolve(__dirname, '../../../src/lib/bible/templates');
    const files = BOOK_KINDS.map((k) => `${k.toLowerCase()}.json`);
    for (const f of files) {
        const raw = fs.readFileSync(path.join(dir, f), 'utf8');
        expect([f, /"type"\s*:\s*"(?:number|condition)"|"playerText"|"tagKey"/.test(raw)]).toEqual([f, false]);
    }
});
