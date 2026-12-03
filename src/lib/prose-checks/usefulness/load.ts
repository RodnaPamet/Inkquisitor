/**
 * The usefulness corpus read from disk (Phase 5.H-b, roadmap 5.H item 3). TOOLING ONLY: the sampling script
 * (`scripts/prose-usefulness.ts`) and the tests read it; no route, usecase, job or page does (the review page reads
 * the committed sample). The files are `tests/fixtures/prose-corpus/` under the working directory.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { corpusBook, heldOutBook, type CorpusBook, type CorpusManifest } from './corpus';

export const CORPUS_DIR = 'tests/fixtures/prose-corpus';

export function readCorpus(root = process.cwd()): { manifest: CorpusManifest; texts: Record<string, string> } {
    const dir = path.join(root, CORPUS_DIR);
    const manifest = JSON.parse(readFileSync(path.join(dir, 'corpus.json'), 'utf8')) as CorpusManifest;
    const texts: Record<string, string> = {};
    for (const b of manifest.books) texts[b.id] = readFileSync(path.join(dir, `${b.id}.txt`), 'utf8');
    return { manifest, texts };
}

export function loadCorpusBooks(root = process.cwd()): CorpusBook[] {
    const { manifest, texts } = readCorpus(root);
    return manifest.books.map((b) => corpusBook(b, texts[b.id]));
}

/** The held-out excerpts (`held-out/<id>.txt`), one book each, read as `heldOutBook` reads them. */
export function loadHeldOutBooks(root = process.cwd()): CorpusBook[] {
    const { manifest, texts } = readCorpus(root);
    const dir = path.join(root, CORPUS_DIR, 'held-out');
    return manifest.books.map((b) => heldOutBook(b, texts[b.id], readFileSync(path.join(dir, `${b.id}.txt`), 'utf8')));
}

/** SHA-256 over the manifest and every text, in book order: the sample names the corpus it was drawn from. */
export function corpusHash(root = process.cwd()): string {
    const { manifest, texts } = readCorpus(root);
    const h = createHash('sha256');
    h.update(JSON.stringify(manifest.books.map((b) => [b.id, b.sheet, b.characters])));
    for (const b of manifest.books) h.update(`\0${b.id}\0${texts[b.id]}`);
    return `sha256:${h.digest('hex')}`;
}
