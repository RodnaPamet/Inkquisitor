/** The fake tool on a project folder of its own, as `tests/helpers/adapter-contract.ts` asks for one (Phase 13.1). */
import { appendFile, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Command, EditorAdapter } from '@/lib/tools/contract';
import { fakeCommand, offerFakeTool, type FakeTool } from '@/lib/tools/fake';
import { testCapabilities, type ContractSubject } from './adapter-contract';

export const INK = (n: number): string => `ink${String(n).padStart(8, '0')}`;

export interface FakeSubject extends ContractSubject {
    readonly program: FakeTool['program'];
}

/** `wrap` puts something between the suite and the adapter: a break made on purpose. */
export async function makeFakeSubject(o: { kind?: 'SCENE' | 'FILES'; wrap?: (a: EditorAdapter) => EditorAdapter } = {}): Promise<FakeSubject> {
    const top = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ink-fake-tool-')));
    const [projectRoot, jobsRoot] = [path.join(top, 'Project'), path.join(top, 'jobs')];
    await mkdir(projectRoot);
    await mkdir(jobsRoot);
    const { sign, verifyMac } = testCapabilities();
    const tool = offerFakeTool({ allowFake: true, projectRoot, jobsRoot, verifyMac })!;
    const { program } = tool;
    await program.placeByHand('A tree of theirs');
    const scene = (n: number): Command =>
        fakeCommand('fake.place', {
            objects: [
                { inkId: INK(1), name: 'Gate', at: [n, 0, 0] },
                { inkId: INK(2), name: 'Tower', at: [0, n, 0] },
            ],
        });
    const files = (n: number): Command =>
        fakeCommand('fake.write', {
            files: [
                { inkId: INK(3), file: 'Notes/gate.txt', text: `gate ${n}` },
                { inkId: INK(4), file: 'Notes/tower.txt', text: `tower ${n}` },
            ],
        });
    return {
        adapter: o.wrap ? o.wrap(tool.adapter) : tool.adapter,
        program,
        projectRoot,
        jobsRoot,
        reading: { id: 'views.capture', version: 1, args: { file: null, views: ['FRONT', 'TOP'], width: 64, height: 64 }, plan: null },
        writing: o.kind === 'FILES' ? files : scene,
        sign,
        fail: (...faults) => program.script(...faults),
        showTooLittle: () => program.showAtMost(0),
        editOneOfOurs: async () => {
            if (o.kind !== 'FILES') return program.moveByHand(INK(1));
            await appendFile(path.join(projectRoot, 'Notes/gate.txt'), ' and a note of theirs');
        },
        dispose: () => rm(top, { recursive: true, force: true }),
    };
}
