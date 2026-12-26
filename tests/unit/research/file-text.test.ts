/**
 * A research brief's attached file as text (issue #41 item 4; owner decision 2026-12-19): the media types the client
 * sends, the reader's blocks as one text, the column's CHECK holding the same list, and every refusal worded.
 */
import fs from 'node:fs';
import path from 'node:path';
import { blocksAsText, DOCUMENT_SOURCE_MEDIA_TYPES, isDocumentMediaType, SOURCE_FILE_ACCEPT, SOURCE_MEDIA_TYPES, sourceMediaTypeOf } from '@/lib/research/file-text';
import { BRIEF_REFUSALS } from '@/lib/research/vocabulary';
import messages from '../../../messages/en.json';
import { codeOf } from '../../helpers/source-blocks';

describe('the media type the client sends', () => {
    it('reads the extension first, since browsers leave some of these types empty', () => {
        expect(sourceMediaTypeOf('notes.md', '')).toBe('text/markdown');
        expect(sourceMediaTypeOf('Notes.MARKDOWN', 'text/plain')).toBe('text/markdown');
        expect(sourceMediaTypeOf('paper.pdf', '')).toBe('application/pdf');
        expect(sourceMediaTypeOf('draft.docx', '')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        expect(sourceMediaTypeOf('book.epub', 'application/octet-stream')).toBe('application/epub+zip');
        expect(sourceMediaTypeOf('notes.txt', 'text/plain')).toBe('text/plain');
        expect(sourceMediaTypeOf('notes', '')).toBe('text/plain');
    });

    it('offers the picker every type the server takes, and the server takes exactly the text and document kinds', () => {
        for (const type of SOURCE_MEDIA_TYPES) expect(SOURCE_FILE_ACCEPT.split(',')).toContain(type);
        for (const ext of ['.txt', '.md', '.pdf', '.docx', '.epub']) expect(SOURCE_FILE_ACCEPT.split(',')).toContain(ext);
        expect(SOURCE_MEDIA_TYPES).toEqual(['text/plain', 'text/markdown', ...Object.keys(DOCUMENT_SOURCE_MEDIA_TYPES)]);
        expect(isDocumentMediaType('application/pdf')).toBe(true);
        expect(isDocumentMediaType('text/plain')).toBe(false);
        expect(isDocumentMediaType('toString')).toBe(false);
    });
});

describe('the reader’s blocks as one text', () => {
    it('puts every heading and paragraph in a paragraph of its own and a break as one blank line more, never fusing two blocks', () => {
        const text = blocksAsText([
            { kind: 'heading', level: 1, text: 'Hawks' },
            { kind: 'para', text: ' A hooded hawk rests on the fist. ' },
            { kind: 'break', strength: 'chapter' },
            { kind: 'break', strength: 'scene' },
            { kind: 'para', text: 'Falconers kept them in the dark.' },
            { kind: 'para', text: '   ' },
            { kind: 'break', strength: 'scene' },
        ]);
        expect(text).toBe('Hawks\n\nA hooded hawk rests on the fist.\n\n\n\nFalconers kept them in the dark.');
        expect(blocksAsText([])).toBe('');
        expect(blocksAsText([{ kind: 'break', strength: 'chapter' }])).toBe('');
    });
});

describe('the database holds the same list (the newest migration naming ResearchSource_shape)', () => {
    it('lists exactly SOURCE_MEDIA_TYPES in the CHECK', () => {
        const dir = path.join(process.cwd(), 'prisma', 'migrations');
        const newest = fs
            .readdirSync(dir)
            .filter((d) => fs.existsSync(path.join(dir, d, 'migration.sql')))
            .sort()
            .map((d) => fs.readFileSync(path.join(dir, d, 'migration.sql'), 'utf8'))
            .filter((sql) => sql.includes('ADD CONSTRAINT "ResearchSource_shape"'))
            .pop()!;
        const check = /ADD CONSTRAINT "ResearchSource_shape"[\s\S]*?IN \(([^)]*)\)/.exec(newest)![1];
        const listed = [...check.matchAll(/'([^']+)'/g)].map((m) => m[1]);
        expect(listed.sort()).toEqual([...SOURCE_MEDIA_TYPES].sort());
    });
});

describe('every refusal a brief can answer is worded on the page', () => {
    it('has a research.errors sentence for each BRIEF_REFUSALS code', () => {
        const errors = (messages as { research: { errors: Record<string, string> } }).research.errors;
        const missing = BRIEF_REFUSALS.filter((code) => typeof errors[code] !== 'string' || errors[code].trim() === '');
        expect(missing).toEqual([]);
    });

    it('lists every reason the brief usecases give by name, the long-job bound a run’s dispatch asks included', () => {
        const read = (file: string) => codeOf(fs.readFileSync(path.resolve(__dirname, '../../..', file), 'utf8'));
        const reasonsIn = (code: string) => [...code.matchAll(/\breason: '([A-Z][A-Z_]*)'/g)].map((m) => m[1]);
        const briefs = read('src/app-layer/usecases/research-briefs.ts');
        const given = new Set(reasonsIn(briefs));
        // A dispatch refused by the workspace's long-job bound (A-67) answers that helper's reason, not one of its own.
        expect(briefs).toMatch(/\bawait assertLongJobRoom\(/);
        for (const reason of reasonsIn(read('src/app-layer/usecases/long-jobs.ts'))) given.add(reason);
        expect(given.size).toBeGreaterThan(5);
        expect([...given].filter((reason) => !(BRIEF_REFUSALS as readonly string[]).includes(reason)).sort()).toEqual([]);
    });
});
