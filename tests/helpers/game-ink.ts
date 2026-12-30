/**
 * The ink goldens (12.9, D75): ten small games (`tests/fixtures/game-ink/games/*.json`, original text) turned into the very
 * thing the exporter writes ink from. A name and a choice go through the bible's own one-line sanitiser, a scene's HTML
 * through the write path's sanitiser (as a save stores it) and then the export's reader. Each golden is the source itself,
 * file for file, under `tests/fixtures/game-ink/goldens/<id>/`, so a person can open one in an ink editor.
 *
 * `npm run export:goldens -- --ink` rewrites them (`scripts/export-goldens.ts`); `tests/unit/game/ink/golden.test.ts`
 * compares, and compiles and plays every one.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { plainLine } from '@/lib/bible/text';
import { scriptScene } from '@/lib/game/ink/paragraphs';
import type { GameScript } from '@/lib/game/ink/script';
import { writeInkSource, type InkSource } from '@/lib/game/ink/write';
import type { GameSnapshotLink } from '@/lib/game/snapshot';
import { storableSceneHtml } from '@/lib/manuscript/scene-html';
import { entry, link } from './game-spec';

export const INK_DIR = path.join(process.cwd(), 'tests', 'fixtures', 'game-ink');
export const INK_GAMES_DIR = path.join(INK_DIR, 'games');
export const INK_GOLDENS_DIR = path.join(INK_DIR, 'goldens');

const id = z.string().regex(/^[a-z0-9]{8,40}$/);
const named = z.object({ id, name: z.string() }).strict();
const fixtureSchema = z
    .object({
        id: z.string().regex(/^[a-z0-9-]+$/),
        about: z.string().min(20),
        title: z.string(),
        characters: z.array(named),
        beats: z.array(named),
        quests: z.array(z.object({ id, slug: z.string(), name: z.string() }).strict()),
        encounters: z.array(z.object({ id, name: z.string(), choices: z.array(z.string()), serves: z.array(id), plays: z.array(id) }).strict()),
        /** In script order. */
        scenes: z.array(z.object({ id, beats: z.array(id), html: z.string() }).strict()),
    })
    .strict();
export type InkFixture = z.infer<typeof fixtureSchema>;

export function inkFixtureIds(): string[] {
    return fs
        .readdirSync(INK_GAMES_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -'.json'.length))
        .sort();
}

export function readInkFixture(fixtureId: string): InkFixture {
    return fixtureSchema.parse(JSON.parse(fs.readFileSync(path.join(INK_GAMES_DIR, `${fixtureId}.json`), 'utf8')));
}

/** The fixture as a recorded game and its script. */
export function inkFixtureScript(f: InkFixture): GameScript {
    const held = new Set([...f.characters, ...f.beats, ...f.quests, ...f.encounters].map((e) => e.id));
    const links: GameSnapshotLink[] = [];
    for (const e of f.encounters) {
        for (const q of e.serves) links.push(link({ id: `cklnk${String(links.length).padStart(20, '0')}`, type: 'serves', fromId: e.id, toId: q }));
        for (const b of e.plays) links.push(link({ id: `cklnk${String(links.length).padStart(20, '0')}`, type: 'plays', fromId: e.id, toId: b }));
    }
    return {
        v: 1,
        game: {
            v: 1,
            bookId: 'ckbook0000000000000000001',
            title: plainLine(f.title),
            entries: [
                ...f.characters.map((c) => entry({ id: c.id, kind: 'CHARACTER', name: plainLine(c.name) })),
                ...f.beats.map((b) => entry({ id: b.id, kind: 'PLOT_BEAT', name: plainLine(b.name) })),
                ...f.quests.map((q) => entry({ id: q.id, kind: 'QUEST', slug: q.slug, name: plainLine(q.name) })),
                ...f.encounters.map((e) => entry({ id: e.id, kind: 'ENCOUNTER', name: plainLine(e.name), fields: e.choices.length > 0 ? { choices: e.choices.map((c) => plainLine(c)) } : {} })),
            ].sort((a, b) => (a.id < b.id ? -1 : 1)),
            links,
            unknown: 0,
        },
        // A mention is kept as a save keeps one: only of an entry of this game.
        scenes: f.scenes.flatMap((s) => scriptScene(s.id, s.beats, storableSceneHtml(s.html, (id) => held.has(id))) ?? []),
    };
}

export function inkFixtureSource(fixtureId: string): InkSource {
    return writeInkSource(inkFixtureScript(readInkFixture(fixtureId)));
}

/** Every file under a golden's folder, by its name with forward slashes. */
export function readInkGolden(fixtureId: string): Map<string, string> {
    const root = path.join(INK_GOLDENS_DIR, fixtureId);
    const files = new Map<string, string>();
    // A golden that is not there yet is no files: the folder is listed once, and never asked about first.
    const list = (dir: string): fs.Dirent[] => {
        try {
            return fs.readdirSync(dir, { withFileTypes: true });
        } catch (err) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
            throw err;
        }
    };
    const walk = (dir: string, prefix: string): void => {
        for (const item of list(dir).sort((a, b) => (a.name < b.name ? -1 : 1))) {
            if (item.isDirectory()) walk(path.join(dir, item.name), `${prefix}${item.name}/`);
            else files.set(`${prefix}${item.name}`, fs.readFileSync(path.join(dir, item.name), 'utf8'));
        }
    };
    walk(root, '');
    return new Map([...files].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

/** Write one golden afresh: the folder holds exactly the source's files. */
export function writeInkGolden(fixtureId: string): void {
    const root = path.join(INK_GOLDENS_DIR, fixtureId);
    fs.rmSync(root, { recursive: true, force: true });
    for (const [name, text] of inkFixtureSource(fixtureId).files) {
        const file = path.join(root, ...name.split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    }
}
