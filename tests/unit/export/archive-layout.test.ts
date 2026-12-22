/**
 * The full export's README says what each research file holds as the rows hold it (Phase 5.H-a, D36; issue #41 item
 * 4): an attached file is kept only as the text read from it, cut where the attach cuts it, and never as the file; the
 * URLs a brief reads are on the brief, not among its files. The sentence is checked against the code that stores the
 * rows, so a moved bound or a widened store makes it say so.
 */
import { BOOK_TABLE_FILES } from '@/lib/export/archive-layout';
import { sanitiseSourceForStorage } from '@/lib/research/storage';
import { parseSchemaModels } from '../../helpers/prisma-schema-models';

const describeOf = (table: string) => BOOK_TABLE_FILES.find((f) => f.table === table)!.describe;
const columnsOf = (model: string) => parseSchemaModels().find((m) => m.name === model)!.scalarFieldNames;

describe('research/sources.jsonl in the README', () => {
    it('states the cut the attach applies, and that the file itself is not kept', () => {
        const text = describeOf('researchSources');
        expect(text).not.toMatch(/as you uploaded it/);
        expect(text).toMatch(/file itself is never stored/);
        const match = /up to ([\d,]+) characters/.exec(text);
        expect(match).not.toBeNull();
        const stated = Number(match![1].replace(/,/g, ''));
        // A text of exactly the stated length is kept whole; one longer is cut to it and said to be cut.
        expect(sanitiseSourceForStorage({ filename: 'notes.txt', text: 'a'.repeat(stated) })).toMatchObject({ truncated: false });
        expect(sanitiseSourceForStorage({ filename: 'notes.txt', text: 'a'.repeat(stated) }).text).toHaveLength(stated);
        const cut = sanitiseSourceForStorage({ filename: 'notes.txt', text: 'a'.repeat(stated + 1) });
        expect(cut.truncated).toBe(true);
        expect(cut.text).toHaveLength(stated);
    });

    it('names URLs only for the file whose rows hold them', () => {
        expect(columnsOf('ResearchSource').some((c) => /url/i.test(c))).toBe(false);
        expect(describeOf('researchSources')).not.toMatch(/URL/i);
        expect(columnsOf('ResearchBrief')).toContain('sourceUrls');
        expect(describeOf('researchBriefs')).toMatch(/URLs/);
    });
});
