import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import sharp from 'sharp';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { awayFor, FIELD, middleOf, reachOf } from '@/components/game/viewer/views';
import { MARKER_ENDS, MARKER_SIZE, markerModelGlb } from '@/lib/game/marker-model';
import { signUp } from '../../e2e/helpers';
import { crateGlb } from '../../helpers/asset-files';
import { expectNoAxeViolations } from '../../helpers/axe-page';
import { box, groundGlb, type Glb } from '../../helpers/glb';

/**
 * A MODEL IN A BROWSER (Phase 14.5, D77), on the local edition's production build and under its own security policy: no
 * policy is broken and no other host is asked for anything (`watched`, on every test). What is drawn is judged by the colour
 * in the middle of a flat side, at a place worked out here, never by an edge: how those are smoothed is each machine's own.
 */
let folder: string;
test.beforeEach(() => {
    folder = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'inkq-viewer-')));
});
test.afterEach(() => rmSync(folder, { recursive: true, force: true }));

type Watching = { broken: string[]; drawing: WebGLRenderingContext[] };
/** Before a page's own code runs: what its policy refuses, and every drawing context it takes. */
async function watched(page: Page): Promise<{ requests: string[]; said: string[] }> {
    await page.addInitScript(() => {
        const watching: Watching = { broken: [], drawing: [] };
        Object.assign(window, { watching });
        document.addEventListener('securitypolicyviolation', (e) => watching.broken.push(`${e.violatedDirective} ${e.blockedURI}`));
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof real>) {
            const context = real.apply(this, args);
            if (String(args[0]).startsWith('webgl') && context) watching.drawing.push(context as WebGLRenderingContext);
            return context;
        } as typeof real;
    });
    const requests: string[] = [];
    const said: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    page.on('console', (m) => void said.push(m.text()));
    return { requests, said };
}
const watching = (page: Page) => page.evaluate(() => (window as unknown as { watching: Watching }).watching.broken);
const drawing = (page: Page) => page.evaluate(() => (window as unknown as { watching: Watching }).watching.drawing.filter((c) => !c.isContextLost()).length);
async function nothingRefused(page: Page, { requests }: { requests: string[] }): Promise<void> {
    expect(await watching(page)).toEqual([]);
    const own = new URL(page.url()).host;
    expect(requests.filter((url) => /^https?:|^wss?:/.test(url) && new URL(url).host !== own)).toEqual([]);
    expect(requests.some((url) => /\/preview\/[0-9a-f]{64}\.gltf$/.test(url)) && requests.some((url) => /\/preview\/[0-9a-f]{64}\.bin$/.test(url))).toBe(true);
}

const at = async (page: Page, url: string, data: unknown, status = 201): Promise<Record<string, { id: string }>> => {
    const res = await page.request.post(url, { data });
    expect([url, res.status()]).toEqual([url, status]);
    return (await res.json()) as Record<string, { id: string }>;
};
/** A game with one asset, and the files made its versions, one after the other. */
async function assetWith(page: Page, models: Buffer[]): Promise<string> {
    const slug = await signUp(page);
    const game = (await at(page, `/api/w/${slug}/books`, { title: 'The Drowned Tower', medium: 'GAME' })).book!.id;
    const elementId = (await at(page, `/api/w/${slug}/books/${game}/elements`, { kind: 'ASSET', name: 'Marker', fields: [{ key: 'asset_type', value: 'prop' }] })).element!.id;
    const all = `/api/w/${slug}/books/${game}/assets`;
    const asset = (await at(page, all, { elementId })).asset!.id;
    for (const [i, bytes] of models.entries()) {
        const file = path.join(folder, `model ${i}.glb`);
        writeFileSync(file, bytes);
        await at(page, `${all}/${asset}/files`, { files: [{ role: 'engine-unreal', path: file }], origin: 'IMPORTED', licence: 'own-work', author: null, sourceUrl: null, obtainedAt: '2026-12-29', parentVersion: null }, 202);
        await expect
            .poll(async () => ((await (await page.request.get(`${all}/${asset}`)).json()) as { newest: { number: number; state: string } | null }).newest, { timeout: 90_000 })
            .toMatchObject({ number: i + 1, state: expect.stringMatching(/^CHECK(ED|_FAILED)$/) });
    }
    await page.goto(`/w/${slug}/books/${game}/assets`);
    return `/w/${slug}/books/${game}/assets`;
}
const viewer = (page: Page) => page.getByTestId('asset-viewer');
async function open(page: Page): Promise<void> {
    await page.getByRole('main').getByRole('button', { name: 'Show the model' }).click();
    await expect(viewer(page)).toHaveAttribute('data-phase', 'drawn', { timeout: 60_000 });
}

interface Seen {
    width: number;
    height: number;
    /** The colour of one point of the picture, from its middle, in halves of its height. */
    colour: (right: number, up: number) => [number, number, number];
    pixels: Buffer;
}
async function seen(page: Page): Promise<Seen> {
    // Moving the focus scrolls by parts of a pixel, and then the same picture is another one.
    await page.getByTestId('viewer-picture').evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        for (let up: Element | null = el; up; up = up.parentElement) up.scrollTop = Math.round(up.scrollTop);
    });
    const { data, info } = await sharp(await page.getByTestId('viewer-picture').screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    return {
        width,
        height,
        pixels: data,
        colour: (right, up) => {
            const [x, y] = [Math.round(width / 2 + (right * height) / 2), Math.round(height / 2 - (up * height) / 2)];
            return [...data.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)] as [number, number, number];
        },
    };
}
const isPink = (r: number, g: number, b: number) => r > 200 && g < 60 && b > 150;
/** The blue of the marker's front end: no light makes that of anything else in the picture. */
const isFront = (r: number, g: number, b: number) => b > 90 && b > 2 * r && b > 1.6 * g;
const share = ({ pixels }: Seen, is: (r: number, g: number, b: number) => boolean): number => {
    let n = 0;
    for (let i = 0; i < pixels.length; i += 3) if (is(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)) n++;
    return n / (pixels.length / 3);
};
/** Which of the three it is most of, or none of them. */
const mostly = ([r, g, b]: [number, number, number]): string => {
    const top = Math.max(r, g, b);
    const rest = [r, g, b].sort((x, y) => x - y)[1]!;
    return top - rest < 25 ? 'grey' : top === r ? 'red' : top === g ? 'green' : 'blue';
};

test('the marker stands the right way up and the right way round, from the front, its left and above', async ({ page }) => {
    test.setTimeout(180_000);
    const network = await watched(page);
    await assetWith(page, [markerModelGlb()]);
    await open(page);
    await expect(page.getByTestId('asset-look-figures')).toContainText('Width1 m');
    await expect(page.getByTestId('asset-look-figures')).toContainText('Height2 m');
    await expect(page.getByTestId('asset-look-figures')).toContainText('Depth3 m');
    await expect(page.getByTestId('asset-look-figures')).toContainText('Triangles36');
    await expect(page.getByTestId('asset-look-simplified')).toHaveCount(0);
    await expectNoAxeViolations(page, 'a model on show');

    const bounds = { low: [-MARKER_SIZE.x / 2, 0, -MARKER_SIZE.z / 2] as [number, number, number], high: [MARKER_SIZE.x / 2, MARKER_SIZE.y, MARKER_SIZE.z / 2] as [number, number, number] };
    const middle = middleOf(bounds);
    // For each view: which end faces it, its colour, and what is to the right, above, and towards the eye, as (x, y, z).
    const views = [
        ['Front', 'front', 'blue', [1, 0, 0], [0, 1, 0], [0, 0, 1]],
        ['Side', 'left', 'red', [0, 0, -1], [0, 1, 0], [1, 0, 0]],
        ['Top', 'top', 'green', [1, 0, 0], [0, 0, -1], [0, 1, 0]],
    ] as const;
    for (const [button, end, colour, right, up, towards] of views) {
        await viewer(page).getByRole('button', { name: button, exact: true }).click();
        const picture = await seen(page);
        const { x, y, z } = MARKER_ENDS[end];
        const from = [x - middle[0], y - middle[1], z - middle[2]];
        const along = (way: readonly number[]) => way.reduce((sum, n, k) => sum + n * from[k]!, 0);
        const half = Math.tan((FIELD * Math.PI) / 360) * (awayFor(reachOf(bounds), picture.width / picture.height) - along(towards));
        const [to, over] = [along(right) / half, along(up) / half];
        expect([button, mostly(picture.colour(to, over))]).toEqual([button, colour]);
        // Mirrored either way there is none of it.
        for (const [a, b] of [[-to, over], [to, -over]] as const) expect([button, a, b, mostly(picture.colour(a, b))]).not.toEqual([button, a, b, colour]);
    }
    // The arrow lies before its front, and past its tip the whole word: wider than it is high.
    const above = await seen(page);
    const dark: Array<[number, number]> = [];
    for (let i = 0; i < above.pixels.length; i += 3) if (above.pixels[i]! < 45 && above.pixels[i + 1]! < 45 && above.pixels[i + 2]! < 60) dark.push([(i / 3) % above.width, Math.floor(i / 3 / above.width)]);
    const rows = [...new Set(dark.map(([, y]) => y))].sort((a, b) => a - b);
    const gap = rows.findIndex((y, i) => i > 0 && y - rows[i - 1]! > 2);
    expect(gap).toBeGreaterThan(0);
    const word = dark.filter(([, y]) => y >= rows[gap]!);
    const [wide, high] = [0, 1].map((k) => Math.max(...word.map((p) => p[k]!)) - Math.min(...word.map((p) => p[k]!)));
    expect(wide!).toBeGreaterThan(1.5 * high!);
    // From behind, none of the two ends that face away or aside is to be seen.
    await viewer(page).getByRole('button', { name: 'Back', exact: true }).click();
    const behind = await seen(page);
    expect(share(behind, isFront)).toBeLessThan(0.002);
    // It has no face the wrong way round, so none is drawn so, and no line of it along an outline: a few single points there
    // are the rounding of whoever draws, and one flat side drawn so is hundreds of times as much.
    await viewer(page).getByRole('button', { name: 'As at the start' }).click();
    await viewer(page).getByRole('button', { name: 'Faces the wrong way round' }).click();
    expect(share(await seen(page), isPink)).toBeLessThan(0.0002);
    await nothingRefused(page, network);
});

test('every button is worked by keyboard alone, and does what it says', async ({ page }) => {
    test.setTimeout(240_000);
    const network = await watched(page);
    // Two levels, a shape for collision, a picture, one box that is inside out, and a part made of lines, which no button shows.
    const inside = box([1, 0, -0.5], [2, 1, 0.5]);
    const more = (g: Glb): void => {
        g.node('Inside_LOD0', g.mesh({ points: inside.points, triangles: inside.triangles.map(([a, b, c]) => [a, c, b] as const) }, 'Inside_LOD0'));
        g.node('Wires', g.mesh(box([3, 0, 0], [4, 9, 1]), 'Wires', { primitive: { mode: 1 } }));
    };
    await assetWith(page, [crateGlb({ levels: [0, 1], also: more })]);
    const press = async (name: string): Promise<void> => {
        const button = page.getByRole('main').getByRole('button', { name, exact: true });
        for (let i = 0; i < 120 && !(await button.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
        await expect(button).toBeFocused();
        await page.keyboard.press('Enter');
    };
    await press('Show the model');
    await expect(viewer(page)).toHaveAttribute('data-phase', 'drawn', { timeout: 60_000 });
    const from = page.getByTestId('viewer-from');
    await expect(from).toHaveText('Seen from the front, a little to the side and above.');
    // What the file holds and the picture does not is said, and is in no figure: the wires reach nine metres up.
    await expect(page.getByTestId('asset-look-simplified')).toContainText('1 part is made of lines or points. It is not drawn, and not in the figures below.');
    await expect(page.getByTestId('asset-look-figures')).toContainText('Height1 m');

    const start = await seen(page);
    let before = start;
    const names = await viewer(page).getByRole('button').allTextContents();
    expect(names).toEqual(['Front', 'Side', 'Back', 'Top', 'As at the start', 'Turn left', 'Turn right', 'Turn up', 'Turn down', 'Nearer', 'Farther', 'Faces the wrong way round', 'Wire', 'Collision shape', 'Level 0', 'Level 1']);
    // Level 0 is what it opens on, so that one is pressed last.
    for (const name of [...names.filter((n) => n !== 'Level 0'), 'Level 0']) {
        await press(name);
        const now = await seen(page);
        expect([name, now.pixels.equals(before.pixels)]).toEqual([name, false]);
        const pink = share(now, isPink);
        if (name === 'As at the start') expect(now.pixels.equals(start.pixels)).toBe(true);
        if (name === 'Faces the wrong way round') {
            await expect(viewer(page).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
            expect([share(before, isPink), pink > 0.01]).toEqual([0, true]);
            await expectNoAxeViolations(page, 'the wrong faces');
        }
        before = now;
    }
    await press('Close the picture');
    await expect(viewer(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Look at it' })).toBeFocused();
    // Its picture came the same way as the rest: by itself, from here.
    expect(network.requests.some((url) => /\/preview\/[0-9a-f]{64}\.webp$/.test(url))).toBe(true);
    await nothingRefused(page, network);
});

test('opened and closed twenty times it leaves no drawing context behind; one the browser takes away is shown again', async ({ page }) => {
    // Drawn on the processor each time takes over two minutes here, and a runner may be slower.
    test.setTimeout(600_000);
    const network = await watched(page);
    await assetWith(page, [markerModelGlb()]);
    for (let i = 0; i < 20; i++) {
        await open(page);
        expect([i, await drawing(page)]).toEqual([i, 1]);
        await page.getByRole('button', { name: 'Close the picture' }).click();
        await expect(viewer(page)).toHaveCount(0);
        expect([i, await drawing(page)]).toEqual([i, 0]);
    }
    expect(network.said.filter((s) => /too many active webgl/i.test(s))).toEqual([]);
    await open(page);
    await page.evaluate(() => (window as unknown as { watching: Watching }).watching.drawing.at(-1)!.getExtension('WEBGL_lose_context')!.loseContext());
    await expect(page.getByTestId('viewer-lost')).toContainText('The picture stopped.');
    await expect(page.getByTestId('asset-look-figures')).toContainText('Height2 m');
    await expectNoAxeViolations(page, 'a picture that stopped');
    await page.getByRole('button', { name: 'Show it again' }).click();
    await expect(viewer(page)).toHaveAttribute('data-phase', 'drawn', { timeout: 60_000 });
    expect(await drawing(page)).toBe(1);
    await nothingRefused(page, network);
});

test('two million triangles are shown as fewer, and that is said; two versions stand side by side under one eye', async ({ page }) => {
    test.setTimeout(300_000);
    const network = await watched(page);
    await assetWith(page, [markerModelGlb(), groundGlb(1_000)]);
    await open(page);
    await expect(page.getByTestId('asset-look-simplified')).toContainText('Version 2 is simplified for viewing.');
    await expect(page.getByTestId('asset-look-simplified')).toContainText(/\d+,\d+ of 2,000,000 triangles are drawn\./);
    const figures = page.getByTestId('asset-look-figures');
    await expect(figures).toContainText('Triangles2,000,000');

    await page.getByRole('main').getByRole('combobox', { name: /^Compare with/ }).click();
    await page.getByRole('option', { name: 'Version 1' }).click();
    await expect(figures).toContainText('Triangles2,000,000361,999,964 less', { timeout: 60_000 });
    await expect(figures).toContainText('Height');
    await expect(viewer(page)).toHaveAttribute('data-phase', 'drawn', { timeout: 60_000 });
    await expect(viewer(page).getByRole('listitem')).toHaveText(['Version 2', 'Version 1']);
    expect(await drawing(page)).toBe(1);
    await viewer(page).getByRole('button', { name: 'Front', exact: true }).click();
    // The marker's front is in the middle of the right half, and nowhere in the left one.
    const both = await seen(page);
    const blueIn = (right: boolean): number => {
        let n = 0;
        for (let i = 0; i < both.pixels.length; i += 3) if (((i / 3) % both.width >= both.width / 2) === right && isFront(both.pixels[i]!, both.pixels[i + 1]!, both.pixels[i + 2]!)) n++;
        return n;
    };
    expect([blueIn(true) > 50, blueIn(false)]).toEqual([true, 0]);
    // What is decided below is about the version of this card, and says so.
    await expect(page.getByRole('main')).not.toContainText('Your decision on version 1');
    await expectNoAxeViolations(page, 'two versions');
    await page.getByRole('button', { name: 'Show this version alone' }).click();
    await expect(viewer(page)).toHaveAttribute('data-phase', 'drawn', { timeout: 60_000 });
    await expect(figures).not.toContainText('less');
    await nothingRefused(page, network);
});

test('a browser that cannot draw shows the figures and says why there is no picture', async ({ page, launchOptions, baseURL }) => {
    test.setTimeout(180_000);
    const where = await assetWith(page, [markerModelGlb()]);
    let plain: Browser | undefined;
    try {
        plain = await chromium.launch({ ...launchOptions, args: ['--disable-3d-apis'] });
        const other = await (await plain.newContext({ baseURL, storageState: await page.context().storageState() })).newPage();
        await other.goto(where);
        expect(await other.evaluate(() => document.createElement('canvas').getContext('webgl2'))).toBeNull();
        await other.getByRole('main').getByRole('button', { name: 'Show the model' }).click();
        await expect(other.getByTestId('viewer-none')).toHaveText('This browser cannot draw it. Its figures are below.', { timeout: 60_000 });
        await expect(other.getByTestId('asset-look-figures')).toContainText('Height2 m');
        await expect(other.getByTestId('asset-look-materials')).toContainText('Materials of version 1: ');
        await expectNoAxeViolations(other, 'no picture');
    } finally {
        await plain?.close();
    }
});
