import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { newCredentials, signUp } from './helpers';

/**
 * A game's four maps in a real browser against the production build (12.6, D74), on the server Playwright starts with
 * `GAME=on`:
 *
 *   - a game's page offers seven maps and a book's three; a game's map is a 404 for a book;
 *   - on "Ways through": an arrow between two levels, "and back again", and both ways are drawn, each with what it needs;
 *     a node dragged stays where it was let go after a reload;
 *   - deleting what a way needs shows it broken on the canvas and in the list, and the map's version does not move;
 *   - "Add everything one step away" says how many first;
 *   - Arrange runs in the layout worker, in the map's one direction;
 *   - two ways that go the same way between two levels each say their own words where the other's are not, and the
 *     canvas's own Undo of a card's move leaves a broken way saying it is broken;
 *   - every action of each of the four from the list view, by keyboard alone, and axe finds nothing.
 */

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function expectNoAxeViolations(page: Page, label: string, include?: string) {
    await page.evaluate(() =>
        Promise.all(
            document
                .getAnimations()
                .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => undefined)),
        ),
    );
    let builder = new AxeBuilder({ page }).withTags(WCAG).exclude('[data-story-canvas]');
    if (include) builder = builder.include(include);
    const { violations } = await builder.analyze();
    expect(
        violations.map((v) => `${label}: ${v.id} (${v.impact}) — ${v.nodes.map((n) => `${n.target.join(' ')} ${n.html.slice(0, 160)}`).join(' | ')}`),
        `${label} has axe violations`,
    ).toEqual([]);
}

/** Press Tab (or Shift+Tab) until `target` holds focus. */
async function tabTo(page: Page, target: Locator, options: { back?: boolean; max?: number } = {}) {
    for (let i = 0; i < (options.max ?? 140); i++) {
        if (await target.evaluate((el) => el === document.activeElement || el.contains(document.activeElement)).catch(() => false)) return;
        await page.keyboard.press(options.back ? 'Shift+Tab' : 'Tab');
    }
    throw new Error(`Tab never reached ${target}`);
}

const node = (elementId: string, x: number, y = 0) => ({ elementId, x, y, w: 220, h: 88, lane: null });
const canvasReady = (page: Page) => expect(page.locator('[data-story-canvas] .tlui-toolbar')).toBeVisible({ timeout: 20_000 });
const saveStatus = (page: Page) => page.getByTestId('map-save-status');
const saved = (page: Page) => expect(saveStatus(page)).toHaveAttribute('data-status', 'saved', { timeout: 15_000 });

async function project(page: Page, slug: string, title: string, medium?: 'GAME') {
    const res = await page.request.post(`/api/w/${slug}/books`, { data: { title, ...(medium ? { medium } : {}) } });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { book: { id: string } }).book.id;
}
async function element(page: Page, api: string, kind: string, name: string) {
    const res = await page.request.post(`${api}/elements`, { data: { kind, name, fields: [] } });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { element: { id: string } }).element.id;
}
async function relate(page: Page, api: string, fromElementId: string, toElementId: string, type: string) {
    const res = await page.request.post(`${api}/relations`, { data: { fromElementId, toElementId, type } });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { relation: { id: string } }).relation.id;
}
interface MapAnswer {
    version: number;
    nodes: Array<{ elementId: string; x: number; y: number }>;
    edges: Array<{ relationId: string; sourceElementId: string; needs?: string; broken?: boolean }>;
}
const mapOf = async (page: Page, api: string, kind: string) => ((await (await page.request.get(`${api}/maps/${kind}`)).json()) as { map: MapAnswer }).map;

async function centreOf(page: Page, elementId: string) {
    // The canvas measures itself at most every 200 ms: just back from the list, its cards are not drawn until it has.
    const card = page.locator(`[data-story-node="${elementId}"]`);
    await expect(card).toBeVisible();
    const box = (await card.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('two ways the same way between two levels: the words of each stand clear of the other’s, and Undo of a move leaves a broken way broken', async ({ page }) => {
    test.setTimeout(120_000);
    const slug = await signUp(page, newCredentials('game-maps-same-way'));
    const game = await project(page, slug, 'The Drowned Bell', 'GAME');
    const api = `/api/w/${slug}/books/${game}`;
    const vault = await element(page, api, 'LEVEL', 'The Drowned Vault');
    const gallery = await element(page, api, 'LEVEL', 'The Bell Gallery');
    const key = await element(page, api, 'ITEM', 'Bell Key');
    // The picker's first two offers between two levels, both taken, the same way.
    const door = await relate(page, api, vault, gallery, 'leads_to');
    const opens = await relate(page, api, vault, gallery, 'opens');
    expect((await page.request.put(`${api}/relations/${door}/fields`, { data: { baseVersion: 1, fields: [{ key: 'needs', value: { all: [{ is: 'HAS', id: key, atLeast: 1 }] } }] } })).status()).toBe(200);
    const edge = (relationId: string) => ({ relationId, sourceElementId: vault, targetElementId: gallery });
    for (const [at, version] of [[{ x: 520, y: 0 }, 0], [{ x: 0, y: 420 }, 1], [{ x: -520, y: 60 }, 2]] as const) {
        // Running right, then straight down, then left: wherever the gallery stands, neither label is over the other.
        expect((await page.request.put(`${api}/maps/level-flow`, { data: { expectedVersion: version, nodes: [node(vault, 0), node(gallery, at.x, at.y)], edges: [edge(door), edge(opens)], freeform: [] } })).status()).toBe(200);
        await page.goto(`/w/${slug}/books/${game}/maps/level-flow`);
        await canvasReady(page);
        const words = (relationId: string) => page.locator(`[data-story-canvas] [data-story-edge-label="${relationId}"]`);
        await expect(words(door)).toContainText('leads to');
        await expect(words(door)).toContainText('needs Bell Key');
        await expect(words(opens)).toHaveText('opens');
        const [a, b] = [(await words(door).boundingBox())!, (await words(opens).boundingBox())!];
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `the two labels with the gallery at ${at.x}, ${at.y}: ${JSON.stringify([a, b])}`).toBe(true);
    }

    // A card moved and saved; then what the way needs is deleted, and another move's save says so.
    const note = page.locator(`[data-story-canvas] [data-story-edge-note="${door}"]`);
    const drag = async (elementId: string, dx: number, dy: number) => {
        await page.locator('[data-story-canvas] [data-testid="tools.select"]').click();
        const at = await centreOf(page, elementId);
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        await page.mouse.move(at.x + dx, at.y + dy, { steps: 8 });
        await page.mouse.up();
    };
    await drag(gallery, 30, 60);
    await saved(page);
    expect((await page.request.delete(`${api}/elements/${key}`)).ok()).toBe(true);
    await drag(vault, 40, -50);
    await expect(note).toContainText('broken', { timeout: 15_000 });
    await saved(page);
    // Undo both moves: the first one's step holds the line as it was while the key was there.
    await page.locator('[data-story-canvas]').click({ position: { x: 8, y: 300 } });
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(note).toHaveText('broken · needs something that was deleted');
    await saved(page);
    await expect(note).toHaveText('broken · needs something that was deleted');
});

test('ways through: draw a way and back again, say what one needs, break it, move a card, add what is one step away, arrange', async ({ page }) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    page.on('pageerror', (err) => problems.push(err.message));
    page.on('console', (msg) => {
        if (msg.type() === 'error' && /Content Security Policy|importScripts|worker/i.test(msg.text())) problems.push(msg.text());
    });
    const slug = await signUp(page, newCredentials('game-maps'));
    const novel = await project(page, slug, 'A Novel');
    const game = await project(page, slug, 'The Drowned Bell', 'GAME');
    const api = `/api/w/${slug}/books/${game}`;

    // The game's page offers seven, a book's three; and a book has no such page.
    const main = page.getByRole('main');
    await page.goto(`/w/${slug}/books/${game}`);
    for (const name of ['Loops and systems', 'What opens what', 'Ways through', 'Quests', 'Plot board', 'Timeline']) await expect(main.getByRole('link', { name, exact: true })).toBeVisible();
    // (The tour links to a map too, so what is counted is the maps, not the links.)
    const offered = () => main.locator('a[href*="/maps/"]').evaluateAll((links) => new Set(links.map((l) => new URL((l as HTMLAnchorElement).href).pathname)).size);
    expect(await offered()).toBe(7);
    await page.goto(`/w/${slug}/books/${novel}`);
    await expect(main.getByRole('link', { name: 'Plot board', exact: true })).toBeVisible();
    expect(await offered()).toBe(3);
    expect((await page.goto(`/w/${slug}/books/${novel}/maps/level-flow`))?.status()).toBe(404);

    const vault = await element(page, api, 'LEVEL', 'The Drowned Vault');
    const gallery = await element(page, api, 'LEVEL', 'The Bell Gallery');
    const key = await element(page, api, 'ITEM', 'Bell Key');
    for (const name of ['The rising water', 'The last ringer']) await relate(page, api, vault, await element(page, api, 'ENCOUNTER', name), 'holds');
    expect((await page.request.put(`${api}/maps/level-flow`, { data: { expectedVersion: 0, nodes: [node(vault, 0), node(gallery, 560)], edges: [], freeform: [] } })).status()).toBe(200);

    await page.goto(`/w/${slug}/books/${game}/maps/level-flow`);
    await canvasReady(page);
    await expect(main.getByRole('heading', { level: 1, name: 'Ways through' })).toBeVisible();

    // An arrow from one level to the other: the way through is the first choice, and "and back again" makes both.
    await page.locator('[data-story-canvas] [data-testid="tools.arrow"]').click();
    const from = await centreOf(page, vault);
    const to = await centreOf(page, gallery);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 8 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    const picker = page.getByRole('dialog', { name: 'How are these related?' });
    await expect(picker).toBeVisible({ timeout: 10_000 });
    await expect(picker.getByRole('radio').first()).toHaveAttribute('aria-checked', 'true');
    await expect(picker.getByRole('radio', { name: 'The Drowned Vault leads to The Bell Gallery' })).toHaveAttribute('aria-checked', 'true');
    await picker.getByRole('checkbox', { name: 'And back again' }).click();
    await expectNoAxeViolations(page, 'the type picker with a way back', '[role="dialog"]');
    await picker.getByRole('button', { name: 'Relate them' }).click();
    await expect(picker).toBeHidden();
    const labels = page.locator('[data-story-canvas] [data-story-edge-label]');
    await expect(labels).toHaveCount(2);
    await saved(page);
    // Two ways, two lines, two labels apart: neither hides the other.
    const boxes = await Promise.all([labels.nth(0).boundingBox(), labels.nth(1).boundingBox()]);
    expect(Math.hypot(boxes[0]!.x - boxes[1]!.x, boxes[0]!.y - boxes[1]!.y)).toBeGreaterThan(20);
    const drawn = await mapOf(page, api, 'level-flow');
    expect(drawn.edges.map((e) => e.sourceElementId).sort()).toEqual([vault, gallery].sort());

    // What the way there needs is said on the relation, in the bible; the map shows it and does not move.
    const there = drawn.edges.find((e) => e.sourceElementId === vault)!.relationId;
    const put = await page.request.put(`${api}/relations/${there}/fields`, { data: { baseVersion: 1, fields: [{ key: 'needs', value: { all: [{ is: 'HAS', id: key, atLeast: 1 }] } }] } });
    expect(put.status()).toBe(200);
    await page.reload();
    await canvasReady(page);
    const note = page.locator(`[data-story-canvas] [data-story-edge-note="${there}"]`);
    await expect(note).toContainText('needs');
    await expect(note).toContainText('Bell Key');
    expect((await mapOf(page, api, 'level-flow')).version).toBe(drawn.version);

    // Delete the key: broken, on the canvas and in the list, in the same word; the map still does not move.
    expect((await page.request.delete(`${api}/elements/${key}`)).ok()).toBe(true);
    await page.reload();
    await canvasReady(page);
    await expect(note).toContainText('broken');
    await expect(page.locator('[data-story-canvas] [data-story-edge-label][data-broken="true"]')).toHaveCount(1);
    await page.locator('#map-view-list').click();
    await expect(page.getByTestId('map-list-relation-note')).toHaveCount(1);
    await expect(page.getByTestId('map-list-relation-note')).toHaveText((await note.textContent())!);
    expect((await mapOf(page, api, 'level-flow')).version).toBe(drawn.version);
    await page.locator('#map-view-canvas').click();

    // Drag a card: it stays where it was let go, after a reload too.
    const start = (await mapOf(page, api, 'level-flow')).nodes.find((n) => n.elementId === gallery)!;
    await page.locator('[data-story-canvas] [data-testid="tools.select"]').click();
    const at = await centreOf(page, gallery);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 60, at.y + 90, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => (await mapOf(page, api, 'level-flow')).version, { timeout: 15_000 }).toBe(drawn.version + 1);
    const moved = (await mapOf(page, api, 'level-flow')).nodes.find((n) => n.elementId === gallery)!;
    expect(moved.y).toBeGreaterThan(start.y + 20);
    await page.reload();
    await canvasReady(page);
    const vaultNow = await centreOf(page, vault);
    expect((await centreOf(page, gallery)).y).toBeGreaterThan(vaultNow.y + 10);
    expect((await mapOf(page, api, 'level-flow')).nodes.find((n) => n.elementId === gallery)).toEqual(moved);

    // One card chosen: everything one step from it, the number first.
    await expect(page.getByTestId('map-add-neighbours')).toHaveAttribute('aria-disabled', 'true');
    await page.mouse.click(vaultNow.x, vaultNow.y);
    await page.getByTestId('map-add-neighbours').click();
    const step = page.getByRole('dialog', { name: 'One step away from The Drowned Vault' });
    await expect(step).toContainText('2 entries linked to it are not on this map yet.');
    await expect(page.locator('[data-story-node]')).toHaveCount(2);
    await expectNoAxeViolations(page, 'one step away', '[role="dialog"]');
    await step.getByRole('button', { name: 'Add 2 entries' }).click();
    await expect(page.locator('[data-story-node]')).toHaveCount(4);
    await expect.poll(async () => (await mapOf(page, api, 'level-flow')).nodes.length, { timeout: 15_000 }).toBe(4);
    expect((await mapOf(page, api, 'level-flow')).edges).toHaveLength(4);

    // Arrange: one button, the worker, left to right.
    await expect(page.getByRole('button', { name: /^Arrange/ })).toHaveCount(1);
    await page.getByTestId('map-arrange').click();
    await expect(page.getByTestId('story-map-surface')).toHaveAttribute('data-layout-thread', 'worker', { timeout: 15_000 });
    await saved(page);

    // The picture on the level's own page says the same.
    await page.goto(`/w/${slug}/books/${game}/elements/${vault}`);
    const preview = main.getByTestId('map-preview-LEVEL_FLOW');
    await expect(preview.getByRole('heading', { name: 'On the map “Ways through”' })).toBeVisible();
    await expect(preview.locator('line[stroke-dasharray]')).toHaveCount(1);
    await expectNoAxeViolations(page, 'a level’s page with its maps', 'main');
    expect(problems).toEqual([]);
});

const MAPS = [
    { slug: 'loop', title: 'Loops and systems', a: ['MECHANIC', 'Dive'], b: ['RESOURCE', 'Breath'], near: ['SYSTEM', 'The tides'] },
    { slug: 'progression', title: 'What opens what', a: ['LEVEL', 'The vault'], b: ['QUEST', 'Ring the bell'], near: ['ITEM', 'Bell Key'] },
    { slug: 'level-flow', title: 'Ways through', a: ['LEVEL', 'The vault'], b: ['LEVEL', 'The gallery'], near: ['ENCOUNTER', 'The rising water'] },
    { slug: 'quests', title: 'Quests', a: ['QUEST', 'Find the key'], b: ['QUEST', 'Ring the bell'], near: ['ENCOUNTER', 'The last ringer'] },
] as const;

for (const m of MAPS) {
    test(`“${m.title}” from its list, by keyboard alone, and axe finds nothing`, async ({ page }) => {
        test.setTimeout(180_000);
        const slug = await signUp(page, newCredentials(`list-${m.slug}`));
        const game = await project(page, slug, 'The keyboard game', 'GAME');
        const api = `/api/w/${slug}/books/${game}`;
        const a = await element(page, api, m.a[0], m.a[1]);
        await element(page, api, m.b[0], m.b[1]);
        const near = await element(page, api, m.near[0], m.near[1]);
        await relate(page, api, a, near, 'related_to');
        expect((await page.request.put(`${api}/maps/${m.slug}`, { data: { expectedVersion: 0, nodes: [node(a, 0)], edges: [], freeform: [] } })).status()).toBe(200);

        await page.goto(`/w/${slug}/books/${game}/maps/${m.slug}`);
        await canvasReady(page);
        await expectNoAxeViolations(page, `${m.title}, the canvas page`);
        const list = page.getByTestId('map-list-view');
        await tabTo(page, page.locator('#map-view-canvas'));
        await page.keyboard.press('ArrowRight');
        await expect(list).toBeVisible();

        // Add an entry.
        await tabTo(page, page.getByRole('main').getByRole('combobox', { name: 'Add an element' }));
        await page.keyboard.press('Enter');
        await page.keyboard.type(m.b[1]);
        await expect(page.getByRole('option', { name: m.b[1] })).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(list.getByTestId('map-list-element')).toHaveCount(2);
        await saved(page);

        // Everything one step away.
        await tabTo(page, list.getByRole('button', { name: `Add one step away: ${m.a[1]}` }));
        await page.keyboard.press('Enter');
        const step = page.getByRole('dialog', { name: `One step away from ${m.a[1]}` });
        await expect(step).toContainText('1 entry linked to it is not on this map yet.');
        await tabTo(page, step.getByRole('button', { name: 'Add 1 entry' }));
        await page.keyboard.press('Enter');
        await expect(step).toBeHidden();
        await expect(list.getByTestId('map-list-element')).toHaveCount(3);
        await expect(list.getByTestId('map-list-relation')).toHaveCount(1);
        await saved(page);

        // Relate two.
        await tabTo(page, page.getByRole('combobox', { name: /From/ }));
        await page.keyboard.press('Enter');
        await page.keyboard.type(m.a[1]);
        await page.keyboard.press('Enter');
        await expect(page.getByRole('option')).toHaveCount(0);
        await tabTo(page, page.getByRole('combobox', { name: /To/ }));
        await page.keyboard.press('Enter');
        await page.keyboard.type(m.b[1]);
        await page.keyboard.press('Enter');
        await tabTo(page, page.getByTestId('map-list-relate'));
        await page.keyboard.press('Enter');
        const picker = page.getByRole('dialog', { name: 'How are these related?' });
        await expect(picker).toBeVisible();
        const back = picker.getByRole('checkbox', { name: 'And back again' });
        const twoWays = m.slug === 'level-flow';
        await expect(back).toHaveCount(twoWays ? 1 : 0);
        if (twoWays) {
            await tabTo(page, back);
            await page.keyboard.press('Space');
        }
        await expectNoAxeViolations(page, `${m.title}, the type picker`, '[role="dialog"]');
        await tabTo(page, picker.getByRole('button', { name: 'Relate them' }));
        await page.keyboard.press('Enter');
        await expect(picker).toBeHidden();
        await expect(list.getByTestId('map-list-relation')).toHaveCount(twoWays ? 3 : 2);
        await saved(page);
        await expectNoAxeViolations(page, `${m.title}, the list`);

        // Asking is reachable by keyboard and opens the interview's setup (12.5a: a game's entries have their packs), which
        // offers a game's voices and no book's; its Cancel closes it.
        const ask = list.getByTestId('map-list-question').first();
        await tabTo(page, ask, { back: true });
        await page.keyboard.press('Enter');
        const setup = page.getByRole('dialog').filter({ has: page.getByTestId('interview-setup') });
        await expect(setup).toBeVisible();
        await expect(setup.getByRole('checkbox', { name: /^Playtester/ })).toBeVisible();
        await expect(setup.getByRole('checkbox', { name: /^Gentle Mentor/ })).toHaveCount(0);
        await tabTo(page, setup.getByRole('button', { name: 'Cancel' }));
        await page.keyboard.press('Enter');
        await expect(setup).toBeHidden();
        await expect(list).not.toContainText('cannot be asked about');

        // Open an entry; Escape closes it.
        await tabTo(page, list.getByRole('button', { name: `Open ${m.a[1]}` }), { back: true });
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog', { name: m.a[1] })).toBeVisible();
        await expectNoAxeViolations(page, `${m.title}, the entry’s sheet`, '[role="dialog"]');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: m.a[1] })).toBeHidden();

        // Remove a relation, then an entry, from the list.
        const links = await list.getByTestId('map-list-relation').count();
        await tabTo(page, list.getByTestId('map-list-remove-edge').first());
        await page.keyboard.press('Enter');
        await expect(list.getByTestId('map-list-relation')).toHaveCount(links - 1);
        await saved(page);
        await tabTo(page, list.getByRole('button', { name: `Remove from map: ${m.near[1]}` }), { back: true });
        await page.keyboard.press('Enter');
        await expect(list.getByTestId('map-list-element')).toHaveCount(2);
        await saved(page);

        // Arrange by key, in its one direction.
        await tabTo(page, page.getByTestId('map-arrange'), { back: true });
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('story-map-surface')).toHaveAttribute('data-layout-thread', 'worker', { timeout: 15_000 });
    });
}
