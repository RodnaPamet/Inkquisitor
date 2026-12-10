import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { newCredentials, signIn, signUp } from './helpers';
import { STUB_BASE_URL } from './stub-server';

/**
 * Collaboration and sharing end to end (Phase 7.3, D46), on the production build with the STUBBED MODEL (D13):
 *
 *   - the author invites an editor to one book; the link is opened signed out in another browser, the invited address
 *     signs in (the test sign-in stands for a provider that vouched for it) and accepts;
 *   - the editor comments on a bible entry and queues an editor question on the author's interview;
 *   - the author sees the comment, closes the open round, and the next round asks the editor's question first, exactly
 *     as written and badged as the editor's; the author answers it;
 *   - the author creates a read-only share link, which opens signed out in a third browser and shows the bible as text.
 *
 * Every new page and panel is held to axe (WCAG 2.1 A/AA) on the way: the invitation (signed out and signed in), the
 * Collaborators settings, the book's Comments page, the interview with its editor questions, the Sharing page and the
 * shared view.
 */
test.use({ baseURL: STUB_BASE_URL });

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function expectNoAxeViolations(page: Page, label: string) {
    await page.evaluate(() =>
        Promise.all(
            document
                .getAnimations()
                .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => undefined)),
        ),
    );
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(
        violations.map((v) => `${label}: ${v.id} (${v.impact}) — ${v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)}`).join(' | ')}`),
        `${label} has axe violations`,
    ).toEqual([]);
}

test('invite → sign in as the invited address → comment → editor question → the author answers it', async ({ page, browser }) => {
    test.setTimeout(180_000);
    const slug = await signUp(page);
    const api = page.request;
    const bookId = ((await (await api.post(`/api/w/${slug}/books`, { data: { title: 'The Salt Roads' } })).json()) as { book: { id: string } }).book.id;
    const elementId = ((await (await api.post(`/api/w/${slug}/books/${bookId}/elements`, { data: { kind: 'CHARACTER', name: 'Mara' } })).json()) as { element: { id: string } }).element.id;
    const started = (await (await api.post(`/api/w/${slug}/books/${bookId}/interviews`, { data: { scope: 'ELEMENT', elementId, depth: 2, detail: 3 } })).json()) as {
        interview: { session: { id: string } };
    };
    const sessionId = started.interview.session.id;

    // The invitation: the link is answered once, its token in the fragment.
    const editorCreds = newCredentials('editor');
    const invited = await api.post(`/api/w/${slug}/invites`, { data: { email: editorCreds.email, kind: 'EDITOR', bookIds: [bookId] } });
    expect(invited.status()).toBe(201);
    const { link } = (await invited.json()) as { link: string };
    expect(link).toMatch(/\/invite#t=[A-Za-z0-9_-]{43}$/);
    await page.goto(`/w/${slug}/settings/collaborators`);
    await expect(page.getByTestId('collaborators-page')).toBeVisible();
    await expectNoAxeViolations(page, 'collaborators settings');

    // The editor opens it signed out, signs in as the invited address and accepts.
    const editorContext = await browser.newContext({ baseURL: STUB_BASE_URL });
    const editor = await editorContext.newPage();
    await editor.goto(link);
    await expect(editor).toHaveURL(/\/invite$/); // the token left the address bar
    await expect(editor.locator('#invite-sign-in')).toBeVisible();
    await expectNoAxeViolations(editor, 'invitation, signed out');
    await editor.locator('#invite-sign-in').click();
    await expect(editor).toHaveURL(/\/login/);
    await signIn(editor, editorCreds);
    await expect(editor).toHaveURL(/\/invite$/, { timeout: 20_000 });
    await expect(editor.locator('#invite-accept')).toBeVisible();
    await expectNoAxeViolations(editor, 'invitation, signed in');
    await editor.locator('#invite-accept').click();
    await expect(editor).toHaveURL(new RegExp(`/w/${slug}/books/${bookId}$`), { timeout: 20_000 });

    // A comment on the bible entry.
    const editorMain = editor.getByRole('main');
    await editor.goto(`/w/${slug}/books/${bookId}/elements/${elementId}`);
    await editorMain.locator(`#comment-new-${elementId}`).fill('How old is Mara when the ferry sinks?');
    await editorMain.locator(`#comment-post-${elementId}`).click();
    await expect(editorMain.getByTestId('comments-panel')).toContainText('How old is Mara when the ferry sinks?');

    // An editor question on the author's interview.
    const question = 'What does Mara refuse to forgive?';
    await editor.goto(`/w/${slug}/books/${bookId}/interviews/${sessionId}`);
    await editorMain.locator('#editor-question-text').fill(question);
    await editorMain.locator('#editor-question-submit').click();
    await expect(editorMain.getByTestId('editor-questions').locator('[data-status="QUEUED"]')).toContainText(question, { timeout: 10_000 });
    // The queue's toast may still be leaving (a toast mid-fade reads as low contrast to axe): wait for it to go.
    await expect(editor.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
    await expectNoAxeViolations(editor, 'interview with editor questions (editor)');

    // The author sees the comment.
    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/books/${bookId}/elements/${elementId}`);
    await expect(main.getByTestId('comments-panel')).toContainText('How old is Mara when the ferry sinks?');
    await page.goto(`/w/${slug}/books/${bookId}/comments`);
    await expect(main).toContainText('How old is Mara when the ferry sinks?');
    await expectNoAxeViolations(page, 'book comments');

    // The open round is closed; the next one asks the editor's question first, as written.
    const view = (await (await api.get(`/api/w/${slug}/books/${bookId}/interviews/${sessionId}`)).json()) as { interview: { round: { number: number } } };
    expect((await api.post(`/api/w/${slug}/books/${bookId}/interviews/${sessionId}/rounds/${view.interview.round.number}/close`, { data: { skipUnanswered: true } })).ok()).toBe(true);
    await page.goto(`/w/${slug}/books/${bookId}/interviews/${sessionId}`);
    await main.locator('#round-next').click();
    const card = main.getByTestId('question-card').filter({ has: page.getByTestId('editor-question-badge') });
    await expect(card).toHaveCount(1, { timeout: 30_000 });
    await expect(card).toContainText(question);
    await card.getByTestId('answer-text').fill('That her brother let the ferry go down.');
    await page.keyboard.press('Control+Enter');
    await expect(card).toHaveAttribute('data-status', 'ANSWERED', { timeout: 10_000 });

    // The editor's queue says it was asked.
    await editor.goto(`/w/${slug}/books/${bookId}/interviews/${sessionId}`);
    await expect(editorMain.getByTestId('editor-questions').locator('[data-status="ASKED"]')).toContainText(question);
    await editorContext.close();
});

test('a read-only share link opens signed out and shows the bible as text', async ({ page, browser }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const api = page.request;
    const bookId = ((await (await api.post(`/api/w/${slug}/books`, { data: { title: 'The Weir' } })).json()) as { book: { id: string } }).book.id;
    expect((await api.post(`/api/w/${slug}/books/${bookId}/elements`, { data: { kind: 'CHARACTER', name: 'Wren <b>Ashdown</b>', summary: 'Keeps the lock.' } })).ok()).toBe(true);

    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/books/${bookId}/sharing`);
    await main.locator('#share-create').click();
    const link = await main.locator('#share-link').inputValue();
    expect(link).toMatch(/\/share#t=[A-Za-z0-9_-]{43}$/);
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
    await expectNoAxeViolations(page, 'sharing');

    const anonymous = await browser.newContext({ baseURL: STUB_BASE_URL });
    const reader = await anonymous.newPage();
    const opened = reader.waitForResponse((r) => r.url().endsWith('/api/share'));
    await reader.goto(link);
    const response = await opened;
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    expect(response.headers()['cache-control']).toContain('no-store');
    const shared = reader.getByTestId('shared-view');
    await expect(shared).toBeVisible({ timeout: 15_000 });
    await expect(shared).toContainText('Keeps the lock.');
    await expectNoAxeViolations(reader, 'shared view');
    // The name was sanitised when it was written, and nothing on the page is markup the author typed.
    await expect(shared.getByRole('heading', { name: 'Wren Ashdown' })).toBeVisible();
    await expect(shared.locator('b')).toHaveCount(0);
    await expect(reader.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // Nothing on the page writes.
    await expect(reader.getByRole('button')).toHaveCount(0);

    // Revoked, it opens nothing.
    await page.reload();
    // Revoking goes through the undo toast: the link stops opening once its window has passed.
    await main.getByTestId('share-links-panel').getByRole('button', { name: /^Revoke link/ }).first().click();
    await expect.poll(async () => (await reader.request.post('/api/share', { data: { token: link.split('#t=')[1] } })).status(), { timeout: 15_000 }).toBe(410);
    await anonymous.close();
});
