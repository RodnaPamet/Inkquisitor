/**
 * THE FAKE TOOL'S ADAPTER (Phase 13.1): the contract, kept whole (`channel.ts`), over a tool that starts nothing. The broker and its
 * page are built against it, and every real adapter runs the same suite it passes.
 *
 * It is offered only to a caller that passes `allowFake: true` (`offerFakeTool`): the tests here, and a test server from
 * 13.2 on. Anywhere else there is none.
 */
import path from 'node:path';
import { ChannelAdapter } from '../channel';
import { adapterError, type Capability, type EditorAdapter, type Tool } from '../contract';
import { FAKE_CATALOGUE } from './commands';
import { FakeProgram } from './program';

export const FAKE_VERSION = '0.0.0-fake';
const ADAPTER_VERSION = '1';

export interface FakeToolOptions {
    /** Never true outside a test and a test server. */
    allowFake: boolean;
    projectRoot: string;
    /** Where the outputs of a call go, in a folder of its own: outside the project. */
    jobsRoot: string;
    /** The tool it stands in for. */
    tool?: Tool;
    /** Whether a capability was made by us: the tool host's key stays with the tool host. */
    verifyMac: (cap: Capability) => boolean;
    now?: () => Date;
}

export interface FakeTool {
    readonly adapter: EditorAdapter;
    /** The editor behind it, for a script of faults and for what a person does there. */
    readonly program: FakeProgram;
}

/** The fake tool, or null for a caller that may not have it. */
export function offerFakeTool(o: FakeToolOptions): FakeTool | null {
    if (o.allowFake !== true) return null;
    const tool = o.tool ?? 'BLENDER';
    const program = new FakeProgram({ tool, projectRoot: o.projectRoot, jobsRoot: o.jobsRoot });
    const adapter = new ChannelAdapter({
        tool,
        catalogue: FAKE_CATALOGUE,
        adapterVersion: ADAPTER_VERSION,
        mode: 'LIVE',
        side: '',
        discover: async () => [{ tool, toolVersion: FAKE_VERSION, executable: path.resolve('/fake-tool'), supported: 'YES' }],
        refusal: (i) => (i.toolVersion === FAKE_VERSION ? null : adapterError('VERSION_UNSUPPORTED')),
        send: (request, gaveUp) => program.send(request, gaveUp),
        verifyMac: o.verifyMac,
        now: o.now,
    });
    return { adapter, program };
}
