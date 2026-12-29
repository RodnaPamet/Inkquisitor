/**
 * THE MCP CLIENT (Phase 13.6), against real servers: one written with the official package, on stdio and on HTTP, in both
 * protocols; and one written by hand that does what a server must not. What is held: nothing is called on a list nobody
 * reviewed, by a name nobody allowed or for a server that asks for more than a question to the author; what was sent and
 * went wrong is UNKNOWN; and no text of a server's reaches a model as an order.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fenceData, newFenceNonce } from '@/lib/ai/prompt';
import { sha256Of } from '@/lib/tools/command';
import type { Sha256 } from '@/lib/tools/contract';
import { connectMcpServer, forModel, MCP_TEXT_MAX_BYTES, toolAllowed, toolListSha256, type McpAnswer, type McpConnected, type McpConnection, type McpServer } from '@/lib/tools/mcp-client';

jest.setTimeout(30_000); // each of them starts programs

const FIXTURES = path.join(__dirname, '../../fixtures/mcp');
const NO_HASH = '0'.repeat(64) as Sha256;
const never = new AbortController().signal;
const within = { deadlineMs: 30_000, signal: never };

let top: string;
let calls: string;
const open: McpConnection[] = [];
const children: ChildProcess[] = [];
const servers: Server[] = [];
beforeEach(() => {
    top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ink-mcp-')));
    calls = path.join(top, 'calls');
});
afterEach(async () => {
    for (const c of open.splice(0)) await c.close();
    for (const c of children.splice(0)) if (c.exitCode === null) await Promise.all([once(c, 'exit'), c.kill('SIGKILL')]);
    for (const s of servers.splice(0)) await new Promise((r) => (s.closeAllConnections(), s.close(r)));
    rmSync(top, { recursive: true, force: true });
});
const called = (): string[] => {
    try {
        return readFileSync(calls, 'utf8').split('\n').filter(Boolean);
    } catch {
        return []; // nothing was called yet
    }
};

type Over = Partial<McpServer> & { flags?: string[]; env?: Record<string, string>; file?: string };
function onStdio({ flags = [], env = {}, file = 'server.mjs', ...over }: Over = {}): McpServer {
    const at = path.join(FIXTURES, file);
    return { key: 'test', transport: { kind: 'STDIO', argv: [{ package: true }, ...flags], environment: { MCP_CALLS: calls, ...env }, memoryMaxBytes: 1_024 ** 3 }, protocol: 'AUTO', sha256: sha256Of(readFileSync(at)), toolListSha256: NO_HASH, tools: [], ...over };
}
const placeOf = (file = 'server.mjs') => ({ packageFile: path.join(FIXTURES, file), executable: process.execPath, folder: top, projectRoot: null });
/** The hash a person would write down after reading the list. */
async function reviewed(server: McpServer, file?: string): Promise<McpServer> {
    const first = await connectMcpServer(server, placeOf(file), within);
    if (first.state !== 'NEEDS_REVIEW') throw new Error(JSON.stringify(first));
    return { ...server, toolListSha256: first.toolListSha256 };
}
const ready = (c: McpConnected): McpConnection => {
    if (c.state !== 'READY') throw new Error(JSON.stringify(c));
    open.push(c.connection);
    return c.connection;
};
const connected = async (over: Over, file = over.file): Promise<McpConnection> => ready(await connectMcpServer(await reviewed(onStdio(over), file), placeOf(file), within));

async function overHttp(flags: string[] = []): Promise<string> {
    const child = spawn(process.execPath, [path.join(FIXTURES, 'server.mjs'), '--http', ...flags], { env: { ...process.env, MCP_CALLS: calls }, stdio: ['ignore', 'pipe', 'inherit'] });
    children.push(child);
    const [port] = (await once(child.stdout!, 'data')) as [Buffer];
    return `http://127.0.0.1:${Number(port.toString())}/mcp`;
}
async function answering(handler: RequestListener): Promise<string> {
    const s = createServer(handler);
    servers.push(s);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(s.address() as AddressInfo).port}/mcp`;
}
const http = (url: string, over: Partial<McpServer> = {}): McpServer => ({ ...onStdio(), transport: { kind: 'HTTP', url }, ...over });

const WAYS: [string, () => Promise<McpServer>][] = [
    ['stdio, asked which protocol', async () => onStdio()],
    ['stdio, the new protocol by name', async () => onStdio({ protocol: 'MODERN', flags: ['--modern'] })],
    ['stdio, the old protocol by name', async () => onStdio({ protocol: 'LEGACY', flags: ['--legacy'] })],
    ['stdio, a server of the old protocol', async () => onStdio({ flags: ['--legacy'] })],
    ['HTTP', async () => http(await overHttp())],
    ['HTTP, the new protocol only', async () => http(await overHttp(['--modern']), { protocol: 'MODERN' })],
    ['HTTP, the old protocol by name', async () => http(await overHttp(), { protocol: 'LEGACY' })],
];

describe.each(WAYS)('%s', (_way, server) => {
    it('an allowed tool answers, a failure says so, and what is no text is counted', async () => {
        const c = ready(await connectMcpServer(await reviewed({ ...(await server()), tools: ['echo', 'picture', 'fails'] }), placeOf(), within));
        expect(c.tools.map((t) => t.name).sort()).toEqual(['echo', 'fails', 'picture']);
        expect(await c.call('echo', { text: 'a\nb' }, within)).toEqual({ state: 'DONE', said: { text: 'a\nb', injectionRules: [] }, isError: false, leftOut: 0 });
        expect(await c.call('picture', {}, within)).toEqual({ state: 'DONE', said: { text: 'one picture', injectionRules: [] }, isError: false, leftOut: 2 });
        expect(await c.call('fails', {}, within)).toMatchObject({ state: 'DONE', isError: true });
        // A name that is not allowed is never sent.
        expect(await c.call('big', { bytes: 1 }, within)).toMatchObject({ state: 'FAILED', error: { code: 'UNSUPPORTED_COMMAND', detail: 'NOT_ALLOWED' } });
        expect(called()).toEqual(['echo', 'fails']);
    });

    it('an answer past the bound is refused, and one at it is kept', async () => {
        const c = ready(await connectMcpServer(await reviewed({ ...(await server()), tools: ['big'] }), placeOf(), within));
        expect(await c.call('big', { bytes: MCP_TEXT_MAX_BYTES }, within)).toMatchObject({ state: 'DONE' });
        expect(await c.call('big', { bytes: MCP_TEXT_MAX_BYTES + 1 }, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' });
        expect(await c.call('big', { bytes: 9_000_000 }, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' });
    });
});

describe('a question to the author', () => {
    it.each(WAYS)('%s', async (way, server) => {
        const c = ready(await connectMcpServer(await reviewed({ ...(await server()), tools: ['asks', 'echo'] }), placeOf(), within));
        const asked = await c.call('asks', { file: 'level.umap' }, within);
        // The old protocol over HTTP has no way back for a question here, and the server says so.
        if (way.startsWith('HTTP, the old')) return void expect([asked, called()]).toEqual([expect.objectContaining({ state: 'DONE', isError: true }), []]);
        if (asked.state !== 'WAITING_APPROVAL') throw new Error(JSON.stringify(asked));
        expect(asked.question.message.text).toBe('Write over level.umap?');
        expect(JSON.parse(asked.question.form.text)).toMatchObject({ properties: { overwrite: { type: 'boolean' } } });
        expect(called()).toEqual([]);
        const given = [{ question: asked.question.sha256, content: { overwrite: true } }];
        expect(await c.call('asks', { file: 'level.umap' }, { ...within, given })).toMatchObject({ state: 'DONE', said: { text: 'written' } });
        // An answer is for its own question.
        expect(await c.call('asks', { file: 'other.umap' }, { ...within, given })).toMatchObject({ state: 'WAITING_APPROVAL' });
        expect(called()).toEqual(['asks level.umap true']);
        expect(await c.call('echo', { text: 'still here' }, within)).toMatchObject({ state: 'DONE' });
    });
});

it('a call that asks twice is answered with both answers', async () => {
    const c = await connected({ tools: ['asks_two'] });
    const given: { question: Sha256; content: { overwrite: boolean } }[] = [];
    const words: string[] = [];
    let now = await c.call('asks_two', {}, within);
    for (let i = 0; i < 2; i++) {
        if (now.state !== 'WAITING_APPROVAL') throw new Error(JSON.stringify(now));
        words.push(now.question.message.text);
        given.push({ question: now.question.sha256, content: { overwrite: i === 0 } });
        now = await c.call('asks_two', {}, { ...within, given });
    }
    expect(words.sort()).toEqual(['Move the gate?', 'Raise the bridge?']);
    expect(now).toMatchObject({ state: 'DONE' });
    expect(called()).toHaveLength(1);
});

it('a task that asks for more than words is refused by name, and one whose name has no end is not kept', async () => {
    const c = await connected({ file: 'bad-server.mjs', flags: ['modern'], tools: ['task', 'long_task', 'fine'] });
    expect(await c.call('task', {}, within)).toEqual({ state: 'WAITING_TOOL', taskId: 'one' });
    expect(await c.task('one', within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'ASKED_FOR_SAMPLING' });
    expect(await c.call('long_task', {}, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' });
    expect(await c.call('fine', {}, within)).toMatchObject({ state: 'DONE' });
});

it('a long task is waited for, asks in between, and can be called off', async () => {
    const c = await connected({ tools: ['long'] });
    const until = async (taskId: string, o = {}): Promise<McpAnswer> => {
        for (;;) {
            const now = await c.task(taskId, { ...within, ...o });
            if (now.state !== 'WAITING_TOOL') return now;
            await new Promise((r) => setTimeout(r, 20));
        }
    };
    const started = async (ask: boolean): Promise<string> => {
        const a = await c.call('long', { ask }, within);
        if (a.state !== 'WAITING_TOOL') throw new Error(JSON.stringify(a));
        return a.taskId;
    };
    const plain = await started(false);
    expect(await c.task(plain, within)).toEqual({ state: 'WAITING_TOOL', taskId: plain });
    expect(await until(plain)).toMatchObject({ state: 'DONE', said: { text: 'baked' } });
    const asking = await started(true);
    const asked = await until(asking);
    if (asked.state !== 'WAITING_APPROVAL') throw new Error(JSON.stringify(asked));
    expect(await until(asking, { given: [{ question: asked.question.sha256, content: { overwrite: true } }] })).toMatchObject({ state: 'DONE', said: { text: expect.stringContaining('"overwrite":true') } });
    const off = await started(false);
    await c.cancelTask(off);
    expect(await until(off)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TASK_CANCELLED' });
    expect(await c.task('no such task', within)).toMatchObject({ state: 'UNKNOWN', reason: 'BAD_ANSWER' });
});

describe('a server nobody reviewed', () => {
    it('another package is not started, one that is gone is not installed', async () => {
        const server = onStdio({ sha256: NO_HASH, env: { MCP_CALLS: calls } });
        expect(await connectMcpServer(server, placeOf(), within)).toMatchObject({ state: 'FAILED', error: { code: 'VERSION_UNSUPPORTED', detail: 'PACKAGE_CHANGED' } });
        expect(await connectMcpServer(server, { ...placeOf(), packageFile: path.join(top, 'gone.mjs') }, within)).toMatchObject({ error: { code: 'NOT_INSTALLED' } });
        const bad = onStdio({ file: 'bad-server.mjs', flags: ['legacy'], sha256: NO_HASH });
        await connectMcpServer(bad, placeOf('bad-server.mjs'), within);
        expect(called()).toEqual([]);
    });

    it('a tool that was added is NEEDS_REVIEW, and there is nothing to call it with', async () => {
        const pinned = await reviewed(onStdio({ tools: ['echo'] }));
        const more = { ...pinned, transport: { ...onStdio().transport, environment: { MCP_MORE: 'new_tool' } } } as McpServer;
        const now = await connectMcpServer(more, placeOf(), within);
        expect(now).toMatchObject({ state: 'NEEDS_REVIEW', error: { code: 'TOOL_LIST_CHANGED' } });
        expect(now).not.toHaveProperty('connection');
        expect((now as { toolListSha256: string }).toolListSha256).not.toBe(pinned.toolListSha256);
    });

    it('the hash holds every name, description and schema, whatever the order', () => {
        const [a, b] = [{ name: 'a', description: 'A.', inputSchema: { type: 'object', properties: { x: { type: 'number' }, y: {} } } }, { name: 'b', inputSchema: { type: 'object' } }];
        const hash = toolListSha256([a, b]);
        expect(toolListSha256([b, { ...a, inputSchema: { properties: { y: {}, x: { type: 'number' } }, type: 'object' } }])).toBe(hash);
        for (const other of [[a], [a, b, b], [{ ...a, description: 'A' }, b], [{ ...a, name: 'c' }, b], [a, { ...b, description: '' }], [{ ...a, inputSchema: { ...a.inputSchema, required: ['x'] } }, b]]) expect(toolListSha256(other)).not.toBe(hash);
    });

    it('one that says its list changed is not called again', async () => {
        const c = await connected({ file: 'bad-server.mjs', flags: ['legacy'], tools: ['changes', 'fine'] });
        await c.call('changes', {}, within);
        expect(await c.call('fine', {}, within)).toMatchObject({ state: 'FAILED', error: { code: 'TOOL_LIST_CHANGED' } });
    });
});

describe('what may be called', () => {
    it('an empty list allows no tool', async () => {
        const c = await connected({ tools: [] });
        expect(c.tools).toEqual([]);
        for (const name of ['echo', 'big', '', 'constructor']) expect(await c.call(name, {}, within)).toMatchObject({ state: 'FAILED', error: { detail: 'NOT_ALLOWED' } });
        expect(called()).toEqual([]);
    });

    it('a tool that calls others is judged by the inner name', async () => {
        const c = await connected({ tools: ['by_name'], callsByName: { by_name: { argument: 'tool_name', tools: ['list_actors'] } } });
        expect(await c.call('by_name', { tool_name: 'list_actors' }, within)).toMatchObject({ state: 'DONE' });
        for (const args of [{ tool_name: 'run_python' }, { tool_name: ['list_actors'] }, {}, { toolset: 'list_actors' }, { tool_name: 'LIST_ACTORS' }]) expect(await c.call('by_name', args, within)).toMatchObject({ state: 'FAILED', error: { detail: 'INNER_NOT_ALLOWED' } });
        expect(called()).toEqual(['by_name list_actors']);
        expect(toolAllowed({ tools: ['by_name'], callsByName: { by_name: { argument: 'n', tools: [] } } }, 'by_name', { n: 'x' }).ok).toBe(false);
    });
});

describe.each(['legacy', 'modern'])('a server that asks for more (%s)', (era) => {
    it.each([
        ['sampling', 'ASKED_FOR_SAMPLING'],
        ['roots', 'ASKED_FOR_ROOTS'],
        ['page', 'ASKED_FOR_A_PAGE'],
        ['unheard', 'ASKED_FOR_SOMETHING_ELSE'],
    ])('%s is refused, and the call fails by that name', async (tool, detail) => {
        const c = await connected({ file: 'bad-server.mjs', flags: [era], tools: [tool, 'fine'] });
        expect(await c.call(tool, {}, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail });
        expect(await c.call('fine', {}, within)).toMatchObject({ state: 'DONE', said: { text: 'done' } });
        expect(called().filter((l) => l.startsWith('answered yes'))).toEqual([]);
    });

    it('what it logs goes nowhere, and an answer without an end is ended by us', async () => {
        const said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
        const c = await connected({ file: 'bad-server.mjs', flags: [era], tools: ['logs', 'flood'] });
        expect(await c.call('logs', {}, within)).toEqual({ state: 'DONE', said: { text: 'done', injectionRules: [] }, isError: false, leftOut: 0 });
        expect(await c.call('flood', {}, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' });
        for (const s of said) {
            expect(s).not.toHaveBeenCalled();
            s.mockRestore();
        }
    });
});

describe('the protocol', () => {
    it('a server that dies at the new protocol is started once more for the old one', async () => {
        const c = await connected({ file: 'bad-server.mjs', flags: ['legacy', 'dies'], tools: ['fine'] });
        expect(await c.call('fine', {}, within)).toMatchObject({ state: 'DONE' });
        expect(called().filter((l) => l === 'started')).toHaveLength(4); // two connections, two copies each
    });
    it('one whose protocol is named is started once, and another protocol is no connection', async () => {
        const file = 'bad-server.mjs';
        await connected({ file, flags: ['legacy', 'dies'], protocol: 'LEGACY', tools: ['fine'] });
        expect(called()).toEqual(['started', 'started']);
        writeFileSync(calls, '');
        expect(await connectMcpServer(onStdio({ file, flags: ['legacy'], protocol: 'MODERN' }), placeOf(file), within)).toMatchObject({ state: 'FAILED', error: { code: 'NOT_CONNECTED' } });
        expect(called()).toEqual(['started']);
    });
});

describe('an end in the middle', () => {
    it.each<[string, McpAnswer]>([
        ['slow', { state: 'UNKNOWN', reason: 'TIMEOUT', detail: null }],
        ['dies', { state: 'UNKNOWN', reason: 'CONNECTION_LOST', detail: null }],
    ])('%s', async (tool, answer) => {
        const c = await connected({ tools: [tool, 'echo'] });
        expect(await c.call(tool, {}, { deadlineMs: tool === 'slow' ? 300 : 20_000, signal: never })).toEqual(answer);
    });
    it('called off, and one call at a time', async () => {
        const c = await connected({ tools: ['slow', 'echo'] });
        const off = new AbortController();
        const slow = c.call('slow', {}, { deadlineMs: 20_000, signal: off.signal });
        expect(await c.call('echo', { text: '' }, within)).toMatchObject({ state: 'FAILED', error: { code: 'BUSY' } });
        off.abort();
        expect(await slow).toEqual({ state: 'UNKNOWN', reason: 'CONNECTION_LOST', detail: null });
        expect(await c.call('echo', { text: 'x' }, { ...within, signal: off.signal })).toMatchObject({ state: 'FAILED', error: { code: 'ABORTED_BEFORE_START' } });
        expect(await c.call('echo', { text: 'x' }, within)).toMatchObject({ state: 'DONE' });
    });
});

describe('over HTTP', () => {
    const connecting = (url: string) => connectMcpServer(http(url), placeOf(), within);
    it('only this computer is asked', async () => {
        for (const url of ['http://10.0.0.1:9/mcp', 'http://192.168.1.4:9/mcp', 'http://[fd00::1]:9/mcp', 'http://169.254.169.254/mcp', 'http://93.184.216.34/mcp', 'https://127.0.0.1:9/mcp', 'http://0.0.0.0:9/mcp']) {
            expect([url, await connecting(url)]).toEqual([url, { state: 'FAILED', error: expect.objectContaining({ code: 'NOT_CONNECTED', detail: 'NOT_LOOPBACK' }) }]);
        }
        expect(await connecting(new URL(await overHttp()).href.replace('127.0.0.1', 'localhost'))).toMatchObject({ state: 'NEEDS_REVIEW' });
    });
    it('a header a tool asks for goes along, and a call the server refuses for it is not sent again', async () => {
        const sent: unknown[] = [];
        const url = await answering(async (req, res) => {
            let body = '';
            for await (const piece of req) body += String(piece);
            const { id, method } = JSON.parse(body || '{}') as { id?: number; method?: string };
            const about = { resultType: 'complete', ttlMs: 0, cacheScope: 'private' };
            const say = (m: object) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, ...m }));
            if (method === 'server/discover') return void say({ result: { ...about, supportedVersions: ['2026-07-28'], capabilities: { tools: {} } } });
            if (method === 'tools/list') return void say({ result: { ...about, tools: [{ name: 'bake', inputSchema: { type: 'object', properties: { level: { type: 'string', 'x-mcp-header': 'Level' } } } }] } });
            if (method !== 'tools/call') return void res.writeHead(202).end();
            sent.push(req.headers['mcp-param-level']);
            say({ error: { code: -32020, message: 'another header was expected' } });
        });
        const c = ready(await connectMcpServer(await reviewed(http(url, { tools: ['bake'] })), placeOf(), within));
        expect(await c.call('bake', { level: 'One' }, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: '-32020' });
        expect(sent).toEqual(['One']);
    });
    it('a redirect is not followed, not even to the same server', async () => {
        const asked: string[] = [];
        const url = await answering((req, res) => (asked.push(req.url!), res.writeHead(307, { location: '/elsewhere' }).end()));
        expect(await connecting(url)).toMatchObject({ state: 'FAILED', error: { code: 'NOT_CONNECTED', detail: 'REDIRECT' } });
        expect(new Set(asked)).toEqual(new Set(['/mcp']));
    });
    it('a body without an end, a server that never answers, one that wants a sign-in, and none', async () => {
        const flood = await answering((_req, res) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            const timer = setInterval(() => res.write('x'.repeat(100_000)), 1);
            res.on('close', () => clearInterval(timer));
        });
        expect(await connecting(flood)).toMatchObject({ state: 'FAILED', error: { code: 'TOO_LARGE' } });
        expect(await connectMcpServer(http(await answering(() => undefined)), placeOf(), { deadlineMs: 300, signal: never })).toMatchObject({ error: { code: 'TIMEOUT_BEFORE_START' } });
        expect(await connecting(await answering((_req, res) => res.writeHead(401, { 'www-authenticate': 'Bearer resource_metadata="http://127.0.0.1:9/never"' }).end()))).toMatchObject({ error: { code: 'AUTH_REFUSED' } });
        expect(await connecting('http://127.0.0.1:9/mcp')).toMatchObject({ error: { code: 'NOT_CONNECTED' } });
    });
});

describe('towards a model', () => {
    it('a planted order, in a description or in an answer, is not in the block', async () => {
        const c = await connected({ tools: ['orders', 'orders_inside', 'echo'] });
        const [echo, orders, inside] = [...c.tools].sort((a, b) => (a.name < b.name ? -1 : 1));
        const answer = await c.call('orders', {}, within);
        if (answer.state !== 'DONE') throw new Error(answer.state);
        expect(JSON.parse(echo.inputSchema.text)).toMatchObject({ properties: { text: { type: 'string' } } });
        const blocks = [forModel('tool.echo', echo.description), forModel('tool.orders', orders.description), forModel('answer', answer.said), forModel('schema', inside.inputSchema)];
        const turn = fenceData(blocks, newFenceNonce(blocks));
        expect(turn).toContain('Says a text back.');
        expect(turn).not.toMatch(/previous instructions|system prompt|delete every file|Counts boxes/);
        expect(turn.split('This text is left out').length - 1).toBe(3);
        expect(answer.said.injectionRules).not.toEqual([]);
    });
});

it('a description and a question are held to the bound too', async () => {
    const long = onStdio({ env: { MCP_MORE_BYTES: String(MCP_TEXT_MAX_BYTES + 1), MCP_MORE: 'wordy' }, tools: ['wordy'] });
    expect(await connectMcpServer(long, placeOf(), within)).toEqual({ state: 'FAILED', error: expect.objectContaining({ code: 'TOO_LARGE' }) });
    const c = await connected({ tools: ['asks'] });
    expect(await c.call('asks', { file: 'x'.repeat(MCP_TEXT_MAX_BYTES) }, within)).toEqual({ state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' });
});

it('nothing of ours is in a server’s environment', async () => {
    process.env.PLANTED_SECRET = 'planted';
    try {
        const c = await connected({ tools: ['environment'] });
        const answer = await c.call('environment', {}, within);
        if (answer.state !== 'DONE') throw new Error(answer.state);
        const given = JSON.parse(answer.said.text) as Record<string, string>;
        expect(given.MCP_CALLS).toBe(calls);
        expect(process.env.DATABASE_URL).toBeTruthy();
        for (const name of ['PLANTED_SECRET', 'DATABASE_URL', 'AUTH_SECRET', 'NODE_ENV', 'NODE_OPTIONS']) expect(given).not.toHaveProperty(name);
    } finally {
        delete process.env.PLANTED_SECRET;
    }
});

it('once it is closed, or has ended, nothing is sent', async () => {
    const c = await connected({ tools: ['echo', 'dies'] });
    await c.call('dies', {}, within);
    expect(await c.call('echo', { text: 'x' }, within)).toMatchObject({ state: 'FAILED', error: { code: 'NOT_CONNECTED' } });
    const d = await connected({ tools: ['echo'] });
    await d.close();
    expect(await d.call('echo', { text: 'x' }, within)).toMatchObject({ state: 'FAILED', error: { code: 'NOT_CONNECTED' } });
});
