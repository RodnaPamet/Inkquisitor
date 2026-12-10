import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Request } from '@playwright/test';
import { newCredentials, signUp, signUpToWelcome } from './helpers';
import { STUB_BASE_URL } from './stub-server';

/**
 * Onboarding and the first session (Phase 7.2, D44), in the browser on the production build with the STUBBED MODEL
 * (the second E2E server, D13).
 *
 * "A first answered question in under two minutes" is held by COUNTED work, never a wall clock: from the welcome page
 * the author types a concept, picks a genre and an audience, and presses one button; the first question is then on
 * the screen, and one more click takes a suggested answer. That is five actions and three writes (the
 * welcome action, the interview's start, the answer). The accepted results then become the book's bible entries
 * through the ordinary review, the board shows the tour, and the sample book and the email pages are walked.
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

/** The author's actions between the welcome page and a first answered question, and the writes they cause. */
const FIRST_ANSWER_ACTIONS_MAX = 5;
const FIRST_ANSWER_WRITES_MAX = 3;

test('from sign-up to a first answered question in five actions; the accepted answers become the bible; the tour', async ({ page }) => {
    test.setTimeout(180_000);
    const slug = await signUpToWelcome(page);
    const main = page.getByRole('main');
    await expect(main.getByTestId('welcome')).toBeVisible();
    await expectNoAxeViolations(page, 'the welcome page');

    const writes: string[] = [];
    const onRequest = (r: Request) => {
        const path = new URL(r.url()).pathname;
        if (r.method() !== 'GET' && path.startsWith(`/api/w/${slug}/`)) writes.push(path);
    };
    page.on('request', onRequest);
    let actions = 0;

    await main.locator('#welcome-concept').fill('A ferrywoman keeps a ledger of every crossing, and the river takes a memory for each name she writes.');
    actions++;
    await main.locator('#welcome-genre-fantasy').click();
    actions++;
    await main.locator('#welcome-audience-adult').click();
    actions++;
    await main.locator('#welcome-submit').click();
    actions++;

    // Straight into the premise session: no setup sheet, no further click; the address becomes the session's own.
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/[^/]+/interviews/(?!new)[^/?]+$`), { timeout: 30_000 });
    const [, , , , bookId, , sessionId] = new URL(page.url()).pathname.split('/');
    const cards = main.locator('[data-testid="round-questions"][data-round="1"]').getByTestId('question-card');
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(5);

    // The round offers a suggested answer (a pick's suggestion is one of its own options): one click answers it.
    const suggested = cards.filter({ has: page.getByTestId('accept-recommended') }).first();
    await expect(suggested).toBeVisible();
    await suggested.getByTestId('accept-recommended').click();
    actions++;
    await expect(suggested).toHaveAttribute('data-status', 'ANSWERED', { timeout: 10_000 });
    page.off('request', onRequest);

    expect(actions).toBeLessThanOrEqual(FIRST_ANSWER_ACTIONS_MAX);
    expect(writes.length).toBeLessThanOrEqual(FIRST_ANSWER_WRITES_MAX);
    expect(writes[0]).toBe(`/api/w/${slug}/onboarding`);

    // The book holds the concept once, as its premise entry's summary; genre and audience are the book's.
    const api = page.request;
    const book = ((await (await api.get(`/api/w/${slug}/books/${bookId}`)).json()) as { book: { genre: string | null; audience: string | null; sample: boolean } }).book;
    expect(book).toMatchObject({ genre: 'Fantasy', audience: 'Adult', sample: false });
    const onboarding = (await (await api.get(`/api/w/${slug}/onboarding`)).json()) as { bookId: string; premiseElementId: string };
    expect(onboarding.bookId).toBe(bookId);
    const premise = ((await (await api.get(`/api/w/${slug}/books/${bookId}/elements/${onboarding.premiseElementId}`)).json()) as { element: { kind: string; summary: string } }).element;
    expect(premise.kind).toBe('PREMISE');
    expect(premise.summary).toContain('ledger of every crossing');

    // Answer the rest, finish the round, and accept a proposed change: the premise's first field comes from an answer.
    for (const card of await cards.all()) {
        if ((await card.getAttribute('data-status')) === 'ANSWERED') continue;
        const kind = await card.getAttribute('data-kind');
        if (kind === 'OPEN' || kind === 'SCENARIO') {
            await card.getByTestId('answer-text').fill('The river takes the memory of whoever she names.');
            await page.keyboard.press('Control+Enter');
        } else {
            await card.getByTestId('answer-option').first().focus();
            await page.keyboard.press('1');
        }
        await expect(card).toHaveAttribute('data-status', 'ANSWERED', { timeout: 10_000 });
    }
    await main.locator('#round-finish').click();
    await expect(main.getByText(/bible changes? (was|were) proposed from this round/)).toBeVisible({ timeout: 30_000 });
    await main.locator('#review-proposals').click();
    await expect(page).toHaveURL(new RegExp(`/interviews/${sessionId}/review$`));
    const proposal = main.getByTestId('field-proposal').first();
    await expect(proposal).toBeVisible({ timeout: 20_000 });
    await proposal.getByRole('button', { name: /^Accept the change/ }).click();
    await expect(proposal.getByTestId('proposal-status')).toHaveText('Accepted', { timeout: 10_000 });
    const after = ((await (await api.get(`/api/w/${slug}/books/${bookId}/elements/${onboarding.premiseElementId}`)).json()) as { element: { versionNumber: number } }).element;
    expect(after.versionNumber).toBeGreaterThan(1);

    // The welcome page is done with: the workspace now opens on its books, and the book's board shows the tour.
    await page.goto(`/w/${slug}`);
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books$`));
    await page.goto(`/w/${slug}/books/${bookId}`);
    const tour = main.getByTestId('onboarding-tour');
    await expect(tour).toBeVisible();
    await expect(tour.getByTestId('tour-progress')).toContainText('0 of 3');
    await expect(tour.getByTestId('tour-topic')).toBeVisible();
    await expectNoAxeViolations(page, 'the book board with the tour');
    await tour.locator('#tour-action-BIBLE').click();
    await expect(tour.getByTestId('tour-step-BIBLE')).toHaveAttribute('data-seen', 'true');
    await tour.locator('#tour-action-CANVAS').click();
    await expect(page).toHaveURL(new RegExp(`/books/${bookId}/maps/relationship$`));
    await page.goto(`/w/${slug}/books/${bookId}`);
    await expect(main.getByTestId('tour-step-CANVAS')).toHaveAttribute('data-seen', 'true');
    await main.locator('#tour-action-GRILL_NEXT').click();
    await expect(page).toHaveURL(new RegExp(`/books/${bookId}/interrogate$`));
    // Every step seen: the tour is gone, and stays gone.
    await page.goto(`/w/${slug}/books/${bookId}`);
    await expect(main.getByTestId('book-board')).toBeVisible();
    await expect(main.getByTestId('onboarding-tour')).toHaveCount(0);
});

test('the sample book is added on request, labelled, and offered once', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUpToWelcome(page);
    const main = page.getByRole('main');
    await main.locator('#welcome-sample-add').click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/[^/]+$`), { timeout: 30_000 });
    await expect(main.getByTestId('sample-book-badge')).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toContainText('sample book');
    // A second one is refused; the welcome page offers to open the one there is.
    const again = await page.request.post(`/api/w/${slug}/onboarding/sample-book`);
    expect(again.status()).toBe(409);
    expect(((await again.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe('SAMPLE_BOOK_EXISTS');
    await page.goto(`/w/${slug}/books`);
    await expect(main.getByTestId('sample-book-badge')).toBeVisible();
});

test('forgot password, a dead reset link, a dead verification link, a dead unsubscribe link, and the email settings', async ({ page }) => {
    test.setTimeout(120_000);
    const creds = newCredentials('mail');
    const slug = await signUp(page, creds);

    // Email settings: unverified, both lifecycle emails off until chosen; a choice is saved.
    await page.goto(`/w/${slug}/settings`);
    const panel = page.getByRole('main').getByTestId('settings-email');
    await expect(panel.getByTestId('email-verified-badge')).toBeVisible();
    const weekly = panel.locator('#email-pref-WEEKLY_PROGRESS');
    await expect(weekly).not.toBeChecked();
    await weekly.click();
    await expect(weekly).toBeChecked();
    await page.reload();
    await expect(page.getByRole('main').locator('#email-pref-WEEKLY_PROGRESS')).toBeChecked();
    await expect(page.getByRole('main').locator('#email-pref-SESSION_REMINDER')).not.toBeChecked();

    // A verification link that was never issued says so, signed in.
    await page.goto(`/verify-email#token=${'0'.repeat(64)}`);
    await expect(page.getByTestId('verify-error')).toBeVisible({ timeout: 10_000 });
    await expectNoAxeViolations(page, 'the verify-email page');

    // Signed out: the sign-in page links to "forgot password", whose answer is the same for any address.
    await page.context().clearCookies();
    await page.goto('/login');
    await page.locator('#login-forgot').click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expectNoAxeViolations(page, 'the forgot-password page');
    await page.locator('#forgot-email').fill('nobody-at-all@example.test');
    await page.locator('#forgot-submit').click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible({ timeout: 10_000 });
    const unknownText = await page.getByTestId('forgot-sent').textContent();
    await page.goto('/forgot-password');
    await page.locator('#forgot-email').fill(creds.email);
    await page.locator('#forgot-submit').click();
    await expect(page.getByTestId('forgot-sent')).toBeVisible({ timeout: 10_000 });
    expect(await page.getByTestId('forgot-sent').textContent()).toBe(unknownText);

    // A reset link that was never issued is refused, and the old password still signs in.
    await page.goto(`/reset-password#token=${'0'.repeat(64)}`);
    await page.locator('#reset-new-password').fill(['a', 'fresh', 'long', 'passphrase', Date.now().toString(36)].join('-'));
    await page.locator('#reset-submit').click();
    await expect(page.locator('#reset-error')).toBeVisible({ timeout: 10_000 });
    await expectNoAxeViolations(page, 'the reset-password page');
    await page.goto('/reset-password');
    await expect(page.getByTestId('reset-missing')).toBeVisible();

    // An unsubscribe link nobody signed changes nothing and says so; no sign-in is asked for.
    await page.goto('/unsubscribe#t=bm90LWEtdG9rZW4.bm90LWEtc2lnbmF0dXJl');
    await expect(page.getByTestId('unsubscribe-invalid')).toBeVisible({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/unsubscribe/);
    await expectNoAxeViolations(page, 'the unsubscribe page');
});
