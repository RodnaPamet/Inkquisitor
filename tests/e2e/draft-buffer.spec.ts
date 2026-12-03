import { expect, test, type Page } from '@playwright/test';
import { signUp } from './helpers';

/**
 * The local draft buffer against the production build (Phase 5.H-b, roadmap 5.H item 1, D37): text typed while the
 * connection is down survives a reload — kept in the browser's IndexedDB, offered back, restored only when the author
 * says so — and once the connection returns and the save lands, the buffer is empty; signing out empties it too.
 */

/** The buffer's drafts as the page's own IndexedDB holds them (never creating the database). */
async function buffered(page: Page): Promise<string[] | null> {
    return page.evaluate(
        () =>
            new Promise<string[] | null>((resolve) => {
                const req = indexedDB.open('inkquisitor-drafts');
                req.onupgradeneeded = () => req.transaction?.abort();
                req.onerror = () => resolve(null);
                req.onsuccess = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains('scenes')) {
                        db.close();
                        resolve([]);
                        return;
                    }
                    const q = db.transaction('scenes', 'readonly').objectStore('scenes').getAll();
                    q.onsuccess = () => {
                        db.close();
                        resolve((q.result as Array<{ html: string }>).map((r) => r.html));
                    };
                    q.onerror = () => resolve(null);
                };
            }),
    );
}

test('text typed offline survives a reload, is restored on request, saved when the connection returns, and cleared at sign-out', async ({ page, context }) => {
    test.setTimeout(120_000);
    page.on('dialog', (d) => void d.accept());
    const slug = await signUp(page);
    const main = page.getByRole('main');
    const book = ((await (await page.request.post(`/api/w/${slug}/books`, { data: { title: 'The Salt Roads' } })).json()) as { book: { id: string } }).book;
    const base = `/api/w/${slug}/books/${book.id}/manuscript`;
    const chapterId = ((await (await page.request.post(`${base}/chapters`, { data: {} })).json()) as { id: string }).id;
    const sceneId = ((await (await page.request.post(`${base}/scenes`, { data: { chapterId } })).json()) as { id: string }).id;
    const sceneUrl = `/w/${slug}/books/${book.id}/manuscript/scenes/${sceneId}`;

    await page.goto(sceneUrl);
    const editor = main.getByTestId('scene-text').getByRole('textbox');
    const save = main.getByTestId('scene-save');
    await editor.click();
    await page.keyboard.type('The tide was high.');
    await expect(save).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    await expect.poll(() => buffered(page)).toEqual([]);

    // The connection drops; the author goes on typing; the save fails, and the text is kept on this device.
    await context.setOffline(true);
    await page.keyboard.type(' Typed while offline.');
    await expect(save).toHaveAttribute('data-state', 'error', { timeout: 10_000 });
    await expect.poll(async () => (await buffered(page))?.join('')).toContain('Typed while offline.');

    // A reload (the connection back, but the leaving save itself lost): the server still has the old text…
    const lose = (route: { abort: () => Promise<void> }) => route.abort();
    await page.route(`**${base}/scenes/${sceneId}/text`, lose);
    await page.route(`**${base}/scenes/${sceneId}/checkpoint`, lose);
    await context.setOffline(false);
    await page.reload();
    await expect(editor).toContainText('The tide was high.');
    await expect(editor).not.toContainText('Typed while offline.');
    // …and the editor offers the kept text back, waiting (read-only) until the author chooses.
    await expect(main.getByTestId('scene-buffer')).toBeVisible();
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await page.unroute(`**${base}/scenes/${sceneId}/text`, lose);
    await page.unroute(`**${base}/scenes/${sceneId}/checkpoint`, lose);
    await main.locator('#scene-buffer-restore').click();
    await expect(editor).toContainText('The tide was high. Typed while offline.');
    await expect(save).toHaveAttribute('data-state', 'saved', { timeout: 10_000 });
    await expect.poll(() => buffered(page)).toEqual([]);
    await page.reload();
    await expect(editor).toContainText('Typed while offline.');
    await expect(main.getByTestId('scene-buffer')).toHaveCount(0);

    // Signing out empties the buffer: nothing of this account waits on the device for the next person.
    await editor.click();
    await page.keyboard.press('End');
    await context.setOffline(true);
    await page.keyboard.type(' Never sent.');
    await expect(save).toHaveAttribute('data-state', 'error', { timeout: 10_000 });
    await expect.poll(async () => (await buffered(page))?.join('')).toContain('Never sent.');
    await page.route('**/scenes/*/text', lose);
    await page.route('**/scenes/*/checkpoint', lose);
    await context.setOffline(false);
    await page.goto('/signout');
    await page.locator('#signout-submit').click();
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
    await expect.poll(() => buffered(page)).toEqual([]);
});
