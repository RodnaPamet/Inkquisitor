import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { expect, test, type Download, type Page } from '@playwright/test';
import { signUp } from './helpers';

/**
 * Exports end to end (Phase 6.2, D39), on the production build with the EXPORTER running beside it (playwright.config.ts
 * starts `scripts/exporter.ts`, the export queue's only consumer): a small book's manuscript is requested as a DOCX
 * and as Markdown (#86), and its bible as Markdown from the Exports page, each is built by the exporter while the page polls, and each
 * downloads through its signed URL — the DOCX holding the scene's words in standard manuscript format, the Markdown
 * bundle the bible's entry.
 */
async function requestAndDownload(page: Page, kindLabel: string): Promise<Download> {
    const main = page.getByRole('main');
    await main.locator('#exports-new').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: kindLabel }).click();
    await dialog.locator('#exports-request-submit').click();
    await expect(dialog).toHaveCount(0);
    const row = main.getByRole('row').filter({ hasText: kindLabel });
    // Built by the exporter; the page polls until the row is ready.
    const button = row.getByRole('button', { name: 'Download' });
    await expect(button).toBeVisible({ timeout: 60_000 });
    const download = page.waitForEvent('download');
    await button.click();
    return download;
}

test('request a DOCX, a Markdown manuscript and a Markdown bible from the Exports page, built by the exporter, and download each', async ({ page }) => {
    test.setTimeout(150_000);
    const slug = await signUp(page);
    const api = page.request;
    const books = `/api/w/${slug}/books`;
    const bookId = ((await (await api.post(books, { data: { title: 'The Lamp Room' } })).json()) as { book: { id: string } }).book.id;
    expect((await api.post(`${books}/${bookId}/elements`, { data: { kind: 'CHARACTER', name: 'Ilse Varga', summary: 'Keeper of the Wennaway light.' } })).status()).toBe(201);
    const chapter = ((await (await api.post(`${books}/${bookId}/manuscript/chapters`, { data: { title: 'The Stair' } })).json()) as { id: string }).id;
    const scene = ((await (await api.post(`${books}/${bookId}/manuscript/scenes`, { data: { chapterId: chapter, title: 'Dawn' } })).json()) as { id: string }).id;
    expect((await api.put(`${books}/${bookId}/manuscript/scenes/${scene}/text`, { data: { html: '<p>The lamp had not been lit for nine years.</p>', baseRevision: 0 } })).status()).toBe(200);

    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/books/${bookId}`);
    await main.locator('#book-exports').click();
    await expect(main.getByRole('heading', { level: 1, name: 'Exports' })).toBeVisible();
    await expect(main.locator('#exports-empty')).toBeVisible();

    const docx = await requestAndDownload(page, 'Manuscript (DOCX)');
    expect(docx.suggestedFilename()).toMatch(/\.docx$/);
    const docxFiles = unzipSync(new Uint8Array(await readFile((await docx.path())!)));
    const body = strFromU8(docxFiles['word/document.xml']);
    expect(body).toContain('The lamp had not been lit for nine years.');
    expect(body).toContain('The Lamp Room');
    // The running header (standard manuscript format): the short title in capitals.
    const header = Object.entries(docxFiles).filter(([n]) => /^word\/header\d*\.xml$/.test(n)).map(([, b]) => strFromU8(b)).join('');
    expect(header).toContain('THE LAMP ROOM');

    // The manuscript as plain Markdown (6.H-a, #86): the chapter as a heading, the scene's words, no scene title.
    const plain = await requestAndDownload(page, 'Manuscript (Markdown)');
    expect(plain.suggestedFilename()).toMatch(/-manuscript\.md$/);
    const text = await readFile((await plain.path())!, 'utf8');
    expect(text).toMatch(/^# The Lamp Room\n/);
    expect(text).toContain('## The Stair');
    expect(text).toContain('The lamp had not been lit for nine years.');
    expect(text).not.toContain('Dawn');

    const md = await requestAndDownload(page, 'Bible (Markdown)');
    expect(md.suggestedFilename()).toMatch(/\.zip$/);
    const mdFiles = unzipSync(new Uint8Array(await readFile((await md.path())!)));
    const entry = Object.keys(mdFiles).find((n) => n.startsWith('character/') && !n.endsWith('_index.md'));
    expect(entry).toBeDefined();
    expect(strFromU8(mdFiles[entry!])).toContain('Keeper of the Wennaway light.');

    // A READY row says when its file goes and that it can be rebuilt; the list holds both.
    await expect(main.getByRole('row').filter({ hasText: 'Manuscript (DOCX)' })).toHaveCount(1);
    await expect(main.getByRole('row').filter({ hasText: 'Manuscript (Markdown)' })).toHaveCount(1);
    await expect(main.getByRole('row').filter({ hasText: 'Bible (Markdown)' })).toHaveCount(1);
});
