/**
 * THE FAKE TOOL'S OWN COMMANDS (Phase 13.1): one for each kind of change the broker has to handle, because the real
 * catalogue's writing commands have no arguments yet. The real one never lists these, and no real adapter takes them.
 * The fake also takes the four reading commands of the real catalogue.
 */
import { z } from 'zod';
import { COMMANDS, projectFileSchema, type CommandCatalogue } from '../catalogue';
import type { Command } from '../contract';
import { inkIdSchema } from '../ink-id';

const ITEMS_MAX = 200;
const onceEach = <T extends { inkId: string }>(items: T[]): boolean => new Set(items.map((i) => i.inkId)).size === items.length;
const metres = z.number().min(-10_000).max(10_000);

/** The endings of the files the fake writes. */
export const FAKE_FILE_EXTENSIONS: readonly string[] = ['.txt'];
/** Where the fake keeps its scene, inside the project. */
export const FAKE_SCENE_FILE = 'Fake/scene.json';

const limits = { version: 1, timeLimitMs: 60_000, answerMaxBytes: 1_024 * 1_024 } as const;

export const FAKE_COMMANDS = {
    'fake.place': {
        ...limits,
        does: 'Puts named boxes in the scene.',
        args: z.strictObject({ objects: z.array(z.strictObject({ inkId: inkIdSchema, name: z.string().min(1).max(80), at: z.tuple([metres, metres, metres]) })).max(ITEMS_MAX).refine(onceEach) }),
        effectsOf: () => ['WRITE_SCENE'],
        writes: ['.json'],
        readBack: 'Every id once, with its name and its place.',
    },
    'fake.write': {
        ...limits,
        does: 'Writes text files into the project.',
        args: z.strictObject({ files: z.array(z.strictObject({ inkId: inkIdSchema, file: projectFileSchema(FAKE_FILE_EXTENSIONS), text: z.string().max(10_000) })).max(ITEMS_MAX).refine(onceEach) }),
        effectsOf: () => ['WRITE_FILE'], // the dry run adds DESTROY when a file is replaced
        writes: FAKE_FILE_EXTENSIONS,
        readBack: 'Each file is read again and compared.',
    },
    'fake.remove': {
        ...limits,
        does: 'Takes boxes of ours out of the scene.',
        args: z.strictObject({ inkIds: z.array(inkIdSchema).max(ITEMS_MAX).refine((ids) => new Set(ids).size === ids.length) }),
        effectsOf: () => ['WRITE_SCENE', 'DESTROY'],
        writes: ['.json'],
        readBack: 'None of the ids is left.',
    },
    'fake.build': {
        ...limits,
        does: 'Runs a number of tests that all pass.',
        args: z.strictObject({ tests: z.int().min(0).max(1_000) }),
        effectsOf: () => ['BUILD'],
        writes: [],
        readBack: 'The report, with more than zero tests run.',
    },
} as const satisfies CommandCatalogue;

export type FakeCommandId = keyof typeof FAKE_COMMANDS;
export type FakeCommandArgs = { readonly [C in FakeCommandId]: z.input<(typeof FAKE_COMMANDS)[C]['args']> };

/** All the fake takes. */
export const FAKE_CATALOGUE: CommandCatalogue = { ...COMMANDS, ...FAKE_COMMANDS };

/** One of the fake's own commands in the contract's shape. The contract's type lists the real ids alone, so this is the one place that says otherwise. */
export function fakeCommand<C extends FakeCommandId>(id: C, args: FakeCommandArgs[C], plan: Command['plan'] = null): Command {
    return { id, version: FAKE_COMMANDS[id].version, args, plan } as unknown as Command;
}
