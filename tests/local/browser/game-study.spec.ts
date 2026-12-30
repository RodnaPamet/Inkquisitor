import { expect, test, type Locator, type Page } from '@playwright/test';
import { signUp } from '../../e2e/helpers';
import { expectNoAxeViolations } from '../../helpers/axe-page';

/**
 * A study of a game in a browser (Phase 17.2; D81), on the local edition's production build, by keyboard alone: reached from
 * Settings, a study is made with both questions answered yes, a sitting is started, three questions are answered, one is
 * skipped, one answer is marked, and the sitting is stopped; the mark waits on "What I found" for the author's Keep. axe on
 * each state. HERE, never in tests/e2e: evidence is kept only in the local edition, and the hosted E2E server refuses every
 * write STUDY_LOCAL_ONLY (`tests/integration/game-study-play.test.ts` holds that refusal).
 */
async function tabTo(page: Page, target: Locator): Promise<void> {
    for (let i = 0; i < 200; i++) {
        if (await target.evaluate((el) => el === document.activeElement)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error('Tab never reached it');
}

test('declare, answer three, mark one, skip one and stop, by keyboard', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page);
    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/settings`);
    await tabTo(page, main.locator('#settings-game-studies'));
    await page.keyboard.press('Enter');
    await expect(main.getByRole('heading', { level: 1, name: 'Studies of games' })).toBeVisible();
    await expect(main.getByTestId('studies-empty')).toBeVisible();
    await expectNoAxeViolations(page, 'no study yet');

    // The study, and the two questions, by keys alone.
    await tabTo(page, main.getByTestId('study-title'));
    await page.keyboard.type('Saltmarsh Lanterns');
    await tabTo(page, main.getByTestId('study-version'));
    await page.keyboard.type('1.4');
    await tabTo(page, main.getByTestId('study-lawful'));
    await page.keyboard.press('Space');
    await tabTo(page, main.getByTestId('study-no-duty'));
    await page.keyboard.press('Space');
    await tabTo(page, main.getByTestId('new-study-submit'));
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/game-studies/[^/]+$`));
    await expect(main.getByRole('heading', { level: 1, name: 'Saltmarsh Lanterns' })).toBeVisible();
    await expect(main.getByTestId('not-backed-up')).toHaveText('Evidence is never backed up or copied off this computer.');
    await expectNoAxeViolations(page, 'a study with no sitting');

    await tabTo(page, main.getByTestId('start-submit'));
    await page.keyboard.press('Enter');
    const question = main.getByTestId('play-question');
    await expect(question).toContainText('What did you do most often in the last ten minutes?');
    await expectNoAxeViolations(page, 'a question asked');

    const answers = ['I gathered reeds and sold them at the jetty for copper.', 'Each bundle took a lantern of oil to find in the fog.', 'A bell rang before the tide came in.'];
    for (const [i, text] of answers.entries()) {
        await tabTo(page, main.getByTestId('play-answer'));
        await page.keyboard.type(text);
        await page.keyboard.press('Control+Enter');
        await expect(main.getByTestId('settled-ask')).toHaveCount(i + 1);
        await expect(main.getByTestId('play-answer')).toHaveValue('');
    }
    await tabTo(page, main.getByTestId('play-skip'));
    await page.keyboard.press('Enter');
    await expect(main.getByTestId('settled-ask')).toHaveCount(4);
    await expect(main.locator('[data-testid="settled-ask"][data-state="SKIPPED"]')).toHaveCount(1);

    // Mark the first answer: what does this note say happened?
    const first = main.getByTestId('settled-ask').first();
    await tabTo(page, first.getByTestId('note-mark'));
    await page.keyboard.press('Enter');
    const form = main.getByTestId('mark-form');
    await expect(form).toBeVisible();
    await expectNoAxeViolations(page, 'marking a note');
    await tabTo(page, form.getByTestId('mark-quote'));
    await page.keyboard.press('Control+A');
    await page.keyboard.type('sold them at the jetty for copper');
    const slots = form.getByTestId('mark-slot-name');
    const names = ['copper', 'reeds', 'the jetty'];
    for (let i = 0; i < (await slots.count()); i++) {
        await tabTo(page, slots.nth(i));
        await page.keyboard.type(names[i] ?? `thing ${i}`);
    }
    await tabTo(page, form.getByTestId('mark-save'));
    await page.keyboard.press('Enter');
    await expect(form).toHaveCount(0);
    await expect(main.getByRole('alert')).toHaveCount(0);

    await tabTo(page, main.getByTestId('stop-sitting'));
    await page.keyboard.press('Enter');
    await expect(main.getByTestId('open-sitting')).toHaveCount(0);
    await expect(main.locator('[data-testid="sittings"] li[data-state="STOPPED"]')).toHaveCount(1);
    await expectNoAxeViolations(page, 'a sitting stopped');

    // The mark is the author's to keep: until then nothing is found.
    // The tabs are one stop, moved along by the arrow keys.
    await tabTo(page, main.getByRole('tab', { name: /Play/ }));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(main.getByRole('tab', { name: /What I found/ })).toHaveAttribute('aria-selected', 'true');
    await expect(main.getByTestId('found-not-assessed')).toBeVisible();
    await tabTo(page, main.getByTestId('claim-keep'));
    await page.keyboard.press('Enter');
    await expect(main.getByTestId('found-not-assessed')).toHaveCount(0);
    await expect(main.getByTestId('found-group')).toHaveCount(1);
    await expectNoAxeViolations(page, 'a mark kept');
});
