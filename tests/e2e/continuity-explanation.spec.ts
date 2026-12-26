import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import pg from 'pg';
import { serverEnv } from './server-env';
import { signUp } from './helpers';
import { STUB_BASE_URL } from './stub-server';

/**
 * The explanation on the Continuity page in a real browser (reasoning roadmap I4 and I4.H; package KC2), against the
 * production build: what a jsdom test cannot see.
 *
 *   - by KEYBOARD ALONE an editor opens an entry's pairs, reaches a fact's source link, dismisses the explanation and
 *     brings it back;
 *   - axe (WCAG 2.1 A and AA) finds nothing with the pairs open, at desktop width and at 360 px;
 *   - at 360 px nothing runs off the page, with a word longer than the screen is wide.
 *
 * The two facts are the worker's (stubbed model). The night that explains them is seeded: an entry is explained only
 * when it has more facts than one deep call holds (a hundred), and a run and its explanation are rows of ids, counts and
 * codes, which `tests/integration/continuity-explanation.test.ts` proves the real night writes.
 */
test.use({ baseURL: STUB_BASE_URL });

/** One unbroken word longer than a 360 px screen is wide: it must wrap, never push the page sideways. */
const LONG_WORD = 'Llanfairharrowweirlockkeeperscottagebythemillandtheoldstonebridge';
const NAME = 'Wren';
const SENTENCES = [`${NAME} keeps the lock at ${LONG_WORD} for the mill.`, `${NAME} drowned the lock at ${LONG_WORD} with the mill.`];

async function seedExplainedNight(bookId: string, elementId: string): Promise<void> {
    const db = new pg.Client({ connectionString: serverEnv(STUB_BASE_URL).DATABASE_URL.replace(/\?.*$/, '') });
    await db.connect();
    try {
        const facts = await db.query<{ id: string; workspaceId: string }>('SELECT "id", "workspaceId" FROM "StoryFact" WHERE "bookId" = $1 AND "supersededAt" IS NULL ORDER BY "createdAt", "id"', [bookId]);
        expect(facts.rows).toHaveLength(2);
        const [older, newer] = facts.rows;
        const runId = `e2erun${elementId}`;
        const key = `CHARACTER:${elementId}`;
        const scope = [older.workspaceId, bookId, runId];
        await db.query(`INSERT INTO "ContinuityRun" ("id", "workspaceId", "bookId", "status", "outcome", "factsRead", "callsMade", "finishedAt") VALUES ($3, $1, $2, 'DONE', 'OK', 130, 1, now() AT TIME ZONE 'UTC')`, scope);
        await db.query(
            `INSERT INTO "ContinuitySelectionSubject" ("id", "workspaceId", "bookId", "runId", "subjectKey", "newFacts", "factsSent", "factsOmitted", "pairsShown", "pairsOmitted", "reasons") VALUES ($3 || 's', $1, $2, $3, $4, 60, 100, 30, 1, 0, ARRAY['NEW_FACTS_CUT'])`,
            [...scope, key],
        );
        await db.query(`INSERT INTO "ContinuitySelectionPair" ("id", "workspaceId", "bookId", "runId", "subjectKey", "newFactId", "oldFactId", "shown") VALUES ($3 || 'p', $1, $2, $3, $4, $5, $6, true)`, [...scope, key, newer.id, older.id]);
    } finally {
        await db.end();
    }
}

/** Press Tab until `target` holds focus (reading the DOM is not interacting with it). */
async function tabTo(page: Page, target: Locator, max = 120) {
    for (let i = 0; i < max; i++) {
        if (await target.evaluate((el) => el === document.activeElement).catch(() => false)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error(`Tab never reached ${target}`);
}

async function expectNoAxeViolations(page: Page, label: string) {
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), label).toEqual([]);
}

test('the explanation by keyboard alone, with axe, and on a 360 px screen', async ({ page }) => {
    test.setTimeout(300_000);
    const slug = await signUp(page);
    const api = page.request;
    const base = `/api/w/${slug}/books`;
    const bookId = ((await (await api.post(base, { data: { title: 'The Weir' } })).json()) as { book: { id: string } }).book.id;
    const element = ((await (await api.post(`${base}/${bookId}/elements`, { data: { kind: 'CHARACTER', name: NAME, summary: SENTENCES.join(' ') } })).json()) as { element: { id: string } }).element;
    const view = async () => (await (await api.get(`${base}/${bookId}/continuity`)).json()) as { liveFacts: number; selection: { subjects: unknown[]; dismissed: number } };
    await expect.poll(async () => (await view()).liveFacts, { timeout: 180_000, intervals: [5_000] }).toBe(2);
    await seedExplainedNight(bookId, element.id);

    const url = `/w/${slug}/books/${bookId}/continuity`;
    await page.goto(url);
    const section = page.getByTestId('continuity-selection');
    await expect(section.getByTestId('selection-subject')).toHaveCount(1);

    await tabTo(page, section.getByTestId('selection-pairs-toggle'));
    await page.keyboard.press('Enter');
    const pair = section.getByTestId('selection-pair');
    await expect(pair).toHaveCount(1);
    await expect(pair).toContainText(SENTENCES[0].replace(/\.$/, ''));
    await expect(pair.getByTestId('selection-pair-why')).toContainText('lock');
    await expectNoAxeViolations(page, 'the explanation, pairs open');

    // Nothing runs off a phone's screen: neither the page, nor a line of the explanation. The lines themselves are measured:
    // the open list clips what overflows it, so a word cut off would leave every box in place.
    await page.setViewportSize({ width: 360, height: 780 });
    const overflow = () =>
        page.evaluate(() => {
            const past: string[] = [];
            const walk = document.createTreeWalker(document.querySelector('[data-testid="continuity-selection"]')!, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                const range = document.createRange();
                range.selectNodeContents(n);
                if ([...range.getClientRects()].some((r) => r.width > 1 && r.right > window.innerWidth + 1)) past.push((n.textContent ?? '').slice(0, 60));
            }
            return { sideways: document.documentElement.scrollWidth - window.innerWidth, past };
        });
    await expect.poll(overflow).toEqual({ sideways: 0, past: [] });
    await expectNoAxeViolations(page, 'the explanation at 360 px');
    await page.setViewportSize({ width: 1280, height: 720 });

    // A fact's source, reached and opened by key.
    const source = pair.getByTestId('selection-fact-source').first().getByRole('link');
    await page.reload();
    await tabTo(page, section.getByTestId('selection-pairs-toggle'));
    await page.keyboard.press('Enter');
    await tabTo(page, source);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/books/${bookId}/elements/${element.id}`));

    // Dismiss, and back.
    await page.goto(url);
    await tabTo(page, section.getByTestId('selection-dismiss'));
    await page.keyboard.press('Enter');
    const back = section.getByTestId('selection-show-dismissed');
    await expect(back).toBeVisible();
    await expect(section.getByTestId('selection-subject')).toHaveCount(0);
    expect((await view()).selection).toMatchObject({ subjects: [], dismissed: 1 });
    await tabTo(page, back);
    await page.keyboard.press('Enter');
    await expect(section.getByTestId('selection-subject')).toHaveCount(1);
    expect((await view()).selection.dismissed).toBe(0);
});
