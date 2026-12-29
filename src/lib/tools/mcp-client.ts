/**
 * THE ONE WAY TO AN MCP SERVER (Phase 13.6, D77), and the one file that loads `@modelcontextprotocol/client`. The tool
 * host alone runs it. We offer no server of our own.
 *
 * WHICH SERVER. An `McpServer` is a constant in our release: how it is reached, the SHA-256 of its package, the hash of
 * its tool list and the tools we may call. None comes from a settings file, a project or a page, and none is fetched
 * (`npx -y`). The package on this computer is hashed before anything is started or asked.
 *
 * WHAT IT MAY BE ASKED:
 *   - its tool list (names, descriptions, input schemas) is hashed on connecting. Another list than the pinned one is
 *     NEEDS_REVIEW, TOOL_LIST_CHANGED, and nothing is called; so is a server that says its list changed meanwhile;
 *   - `tools` is the whole allowlist, by name: empty allows nothing;
 *   - a tool that calls others by name (`callsByName`) is judged by the INNER name.
 *
 * WHAT IT MAY ASK US: nothing but a question to the author, in words and a form (WAITING_APPROVAL). The call is called
 * off; when the author has answered, it is made again with their answers, each given only to the very same question.
 * Sampling, roots and a page to open are refused in both protocols, by name, and the call fails. What it logs is dropped.
 * A task that takes long is WAITING_TOOL, and is asked about with `task`.
 *
 * WHAT IT SAYS IS UNTRUSTED: refused past `MCP_TEXT_MAX_BYTES`, and scanned for orders. `forModel` is the only shape in
 * which any of it goes towards a model: a data block, which the prompt builder fences, and in the place of a text that
 * reads as an order a sentence of ours. No link in it is ever opened. A picture is counted and not shown.
 *
 * A CALL THAT WENT WRONG is FAILED only while nothing was sent. After that it is UNKNOWN, with what went wrong by name: it
 * may have done anything, so its adapter reads back (`contract.ts`, rule 2). Nothing here sends a call twice, and one
 * call is made at a time.
 *
 * THE PROTOCOL. AUTO asks a server which it speaks. On stdio that may cost a server of the old protocol its life, and
 * then a second copy is started for the old one. So a server that opens an editor or takes a port names its protocol.
 *
 * Node only.
 */
import { Client, ReadBuffer, serializeMessage, StreamableHTTPClientTransport, type CallToolResult, type ElicitRequestFormParams, type JSONRPCMessage, type Tool, type Transport } from '@modelcontextprotocol/client';
import { TasksClientExtension, type DetailedTask } from '@modelcontextprotocol/client/ext/tasks';
import { canonicalJsonStringify } from '@/lib/audit/canonical-hash';
import { scanInjection } from '@/lib/ai/guard';
import type { AuthorDataBlock } from '@/lib/ai/prompt';
import { hashFile } from './checkpoint/files';
import { sha256Of } from './command';
import { adapterError, refused, type AdapterError, type Result, type Sha256, type UnknownReason } from './contract';
import { startHelper, type Helper } from './launch';
import { localFetch, type LocalRefusalWhy } from './local-fetch';

/** Of one answer, of one tool's description and schema, of one question and its form. */
export const MCP_TEXT_MAX_BYTES = 256 * 1_024;
/** One message on the wire. A long tool list is one message. */
const MESSAGE_MAX_BYTES = 4 * MCP_TEXT_MAX_BYTES;
const LIST_PAGES_MAX = 16;
const TOOLS_MAX = 2_000;
const PROBE_MAX_MS = 5_000;
const CLOSE_MAX_MS = 2_000;
/** A server started for one job does not outlive it; this is for one nobody closed. */
const SERVER_MAX_MS = 2 * 60 * 60_000;

export const MODERN_PROTOCOL = '2026-07-28';

export interface McpServer {
    readonly key: string;
    readonly transport:
        | { readonly kind: 'STDIO'; /** Whole arguments. `{ package: true }` is the package's own path. */ readonly argv: readonly (string | { readonly package: true })[]; readonly environment?: Readonly<Record<string, string>>; readonly memoryMaxBytes: number }
        | { readonly kind: 'HTTP'; readonly url: string };
    /** MODERN: 2026-07-28 and no other. LEGACY: the handshake from before it. */
    readonly protocol: 'AUTO' | 'MODERN' | 'LEGACY';
    /** Of the package file, as it was released. */
    readonly sha256: Sha256;
    readonly toolListSha256: Sha256;
    /** The names we may call. Empty: none. */
    readonly tools: readonly string[];
    /** Tools that call another by its name: which argument holds it, and the names it may hold. */
    readonly callsByName?: Readonly<Record<string, { readonly argument: string; readonly tools: readonly string[] }>>;
}

/** Where it is on this computer, found by the adapter that owns it. */
export interface McpPlace {
    readonly packageFile: string;
    /** STDIO: the program that runs it (it may be the package itself), and the folder it starts in. */
    readonly executable?: string;
    readonly folder?: string;
    readonly projectRoot: string | null;
}

/** A text of the server's, whole, with the rules it set off. */
export interface SeenText {
    readonly text: string;
    readonly injectionRules: readonly string[];
}
export interface McpTool {
    readonly name: string;
    readonly description: SeenText;
    /** As JSON. Its fields have descriptions too, and they are the server's words. */
    readonly inputSchema: SeenText;
}
export interface McpQuestion {
    /** Of its words and its form: an answer is for this question and no other. */
    readonly sha256: Sha256;
    readonly message: SeenText;
    /** The form it wants filled in, a JSON schema. */
    readonly form: SeenText;
}
export interface McpGiven {
    readonly question: Sha256;
    readonly content: Readonly<Record<string, string | number | boolean | string[]>>;
}
export type McpAnswer =
    | { readonly state: 'DONE'; readonly said: SeenText; /** The server calls its own answer a failure. */ readonly isError: boolean; /** Pictures, sounds and links, which are not kept. */ readonly leftOut: number }
    | { readonly state: 'WAITING_APPROVAL'; readonly question: McpQuestion }
    | { readonly state: 'WAITING_TOOL'; readonly taskId: string }
    /** Nothing was sent. */
    | { readonly state: 'FAILED'; readonly error: AdapterError }
    /** It was sent, and this is what came of it. `detail` is a code of ours, or the number of the server's own error. */
    | { readonly state: 'UNKNOWN'; readonly reason: UnknownReason; readonly detail: string | null };

export interface McpCallOptions {
    readonly deadlineMs: number;
    readonly signal: AbortSignal;
    /** The author's answers to the questions this very call asked before, all of them: a server may ask more than one. */
    readonly given?: readonly McpGiven[];
}
export interface McpConnection {
    readonly toolListSha256: Sha256;
    /** The tools we may call, as the server describes them. */
    readonly tools: readonly McpTool[];
    call(tool: string, args: Readonly<Record<string, unknown>>, o: McpCallOptions): Promise<McpAnswer>;
    /** How a long task stands. */
    task(taskId: string, o: McpCallOptions): Promise<McpAnswer>;
    cancelTask(taskId: string): Promise<void>;
    close(): Promise<void>;
}
export type McpConnected =
    | { readonly state: 'READY'; readonly connection: McpConnection }
    /** Closed again. The hash is what a person compares when the pin is moved. */
    | { readonly state: 'NEEDS_REVIEW'; readonly error: AdapterError; readonly toolListSha256: Sha256 }
    | { readonly state: 'FAILED'; readonly error: AdapterError };

// ─── What it says ──────────────────────────────────────────────────

const tooLong = (...texts: string[]): boolean => texts.reduce((n, t) => n + Buffer.byteLength(t), 0) > MCP_TEXT_MAX_BYTES;
const seen = (text: string): SeenText => ({ text, injectionRules: scanInjection(text).ruleIds });

/** A server's text on its way to a model: a block to fence, or our own sentence in the place of one that reads as an order. */
export const forModel = (label: string, said: SeenText): AuthorDataBlock => ({
    label,
    text: said.injectionRules.length === 0 ? said.text : 'This text is left out: it holds words written as an order to an assistant.',
});

/** The hash of a tool list: every tool, by name, description and input schema, whatever order they came in. */
export function toolListSha256(tools: readonly { name: string; description?: string; inputSchema: unknown }[]): Sha256 {
    const lines = tools.map((t) => canonicalJsonStringify({ name: t.name, description: t.description ?? null, inputSchema: t.inputSchema }));
    return sha256Of(JSON.stringify(lines.sort()));
}

function saidIn(result: CallToolResult): { text: string; leftOut: number } {
    const texts: string[] = [];
    let leftOut = 0;
    for (const c of result.content ?? []) {
        if (c.type === 'text') texts.push(c.text);
        else if (c.type === 'resource' && 'text' in c.resource) texts.push(c.resource.text);
        else leftOut++;
    }
    if (result.structuredContent !== undefined) texts.push(JSON.stringify(result.structuredContent));
    return { text: texts.join('\n'), leftOut };
}

// ─── The wire ──────────────────────────────────────────────────────

type Refusal = LocalRefusalWhy | (typeof ASKED)[keyof typeof ASKED] | 'ASKED_FOR_SOMETHING_ELSE' | 'ASKED_FOR_A_PAGE';
/** What became known on the wire while a call was under way. The first of them says why it ended. */
interface Watch {
    refusal: Refusal | null;
    listChanged: boolean;
    /** Ends the call under way. */
    stop: () => void;
}
const ASKED = { 'sampling/createMessage': 'ASKED_FOR_SAMPLING', 'roots/list': 'ASKED_FOR_ROOTS' } as const;

/** What a message asks of us beyond a question in words: the reason to refuse it, or null. */
function askedFor(method: string, params: unknown): Refusal | null {
    if (method === 'ping') return null;
    if (method !== 'elicitation/create') return Object.hasOwn(ASKED, method) ? ASKED[method as keyof typeof ASKED] : 'ASKED_FOR_SOMETHING_ELSE';
    return (params as { mode?: unknown } | undefined)?.mode === 'url' ? 'ASKED_FOR_A_PAGE' : null;
}
/** Both protocols: a request of its own (before 2026-07-28), or requests inside an answer (since). */
function asksIn(message: JSONRPCMessage): { method: string; params: unknown }[] {
    if ('method' in message) return 'id' in message ? [{ method: message.method, params: message.params }] : [];
    const inside = 'result' in message ? (message.result as { inputRequests?: unknown }).inputRequests : undefined;
    if (typeof inside !== 'object' || inside === null) return [];
    return Object.values(inside).map((r) => ({ method: String((r as { method?: unknown } | null)?.method), params: (r as { params?: unknown } | null)?.params }));
}

/** Every message of the server's is seen here first, whatever the protocol and before the library reads it. */
function watched<T extends Transport>(transport: T, watch: Watch): T {
    let deliver: Transport['onmessage'];
    transport.onmessage = (message, extra) => {
        if ('method' in message && !('id' in message)) {
            if (message.method === 'notifications/message') return; // its log
            if (message.method === 'notifications/tools/list_changed') watch.listChanged = true;
        }
        const refusal = asksIn(message).map((r) => askedFor(r.method, r.params)).find((r) => r !== null);
        if (refusal) {
            watch.refusal ??= refusal;
            watch.stop();
        }
        deliver?.(message, extra);
    };
    return new Proxy(transport, {
        get(inner, name) {
            if (name === 'onmessage') return deliver;
            const value: unknown = Reflect.get(inner, name);
            return typeof value === 'function' ? value.bind(inner) : value;
        },
        set(inner, name, value) {
            if (name === 'onmessage') deliver = value as Transport['onmessage'];
            else Reflect.set(inner, name, value);
            return true;
        },
    });
}

/** The server as a program of ours: `startHelper`'s rules for the program, its environment, its memory and its end. */
class HelperTransport implements Transport {
    onclose?: () => void;
    onerror?: (error: Error) => void;
    onmessage?: Transport['onmessage'];
    /** The library takes a transport with these two for one that talks to a process. */
    readonly stderr = null;
    readonly pid = null;
    private helper: Helper | null = null;
    private closed = false;
    private readonly buffer = new ReadBuffer({ maxBufferSize: MESSAGE_MAX_BYTES });

    constructor(
        private readonly begin: (onOutput: (piece: Buffer) => void) => Promise<Helper>,
        private readonly watch: Watch,
    ) {}

    async start(): Promise<void> {
        this.helper = await this.begin((piece) => this.take(piece));
        void this.helper.over.then(() => this.isClosed());
    }
    private take(piece: Buffer): void {
        if (this.closed) return;
        try {
            this.buffer.append(piece);
        } catch {
            this.watch.refusal ??= 'TOO_LARGE';
            this.watch.stop();
            void this.close();
            return;
        }
        for (;;) {
            try {
                const message = this.buffer.readMessage();
                if (message === null) return;
                this.onmessage?.(message);
            } catch (err) {
                this.onerror?.(err as Error); // a line that is no message: the next one may be
            }
        }
    }
    private isClosed(): void {
        if (this.closed) return;
        this.closed = true;
        this.buffer.clear();
        this.onclose?.();
    }
    async send(message: JSONRPCMessage): Promise<void> {
        if (!this.helper?.write(serializeMessage(message))) throw new Error('the server has ended');
    }
    /** Its input is closed first: a server ends by itself then, and what it holds is put away. */
    async close(): Promise<void> {
        const { helper } = this;
        if (!helper) return this.isClosed();
        helper.endInput();
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([helper.over, new Promise<void>((r) => (timer = setTimeout(r, CLOSE_MAX_MS)))]);
        clearTimeout(timer);
        await helper.stop();
        this.isClosed();
    }
}

// ─── Connecting ────────────────────────────────────────────────────

const nothing = (): void => undefined;
const SILENT = { debug: nothing, info: nothing, warn: nothing, error: nothing, log: nothing };
/** An answer is text to us, so no schema of the server's is ever compiled. */
const NO_VALIDATOR = { getValidator: () => (input: unknown) => ({ valid: true as const, data: input as never, errorMessage: undefined }) };

type Ends = { readonly signal: AbortSignal; readonly deadlineMs: number };
const until = ({ signal, deadlineMs }: Ends, more: AbortSignal): { signal: AbortSignal; late: AbortSignal } => {
    const late = AbortSignal.timeout(deadlineMs);
    return { signal: AbortSignal.any([signal, late, more]), late };
};

/** Why there is no connection. The library's own words go no further. */
function errorOf(err: unknown, watch: Watch, late: AbortSignal, signal: AbortSignal): AdapterError {
    if (watch.refusal) return watch.refusal === 'TOO_LARGE' ? adapterError('TOO_LARGE') : adapterError('NOT_CONNECTED', watch.refusal);
    if (signal.aborted) return adapterError('ABORTED_BEFORE_START');
    if (late.aborted) return adapterError('TIMEOUT_BEFORE_START');
    const status = (err as { status?: unknown; data?: { status?: unknown } } | null)?.data?.status ?? (err as { status?: unknown } | null)?.status;
    if (status === 401 || status === 403) return adapterError('AUTH_REFUSED');
    return adapterError('NOT_CONNECTED');
}

async function packageIsOurs(server: McpServer, place: McpPlace, signal: AbortSignal): Promise<AdapterError | null> {
    try {
        const { sha256 } = await hashFile(place.packageFile, signal);
        return sha256 === server.sha256 ? null : adapterError('VERSION_UNSUPPORTED', 'PACKAGE_CHANGED');
    } catch {
        return signal.aborted ? adapterError('ABORTED_BEFORE_START') : adapterError('NOT_INSTALLED');
    }
}

export async function connectMcpServer(server: McpServer, place: McpPlace, o: Ends & { environment?: Readonly<Record<string, string | undefined>> }): Promise<McpConnected> {
    const failed = (error: AdapterError): McpConnected => ({ state: 'FAILED', error });
    const wrongPackage = await packageIsOurs(server, place, o.signal);
    if (wrongPackage) return failed(wrongPackage);

    const gaveUp = new AbortController();
    const watch: Watch = { refusal: null, listChanged: false, stop: () => gaveUp.abort() };
    const { signal, late } = until(o, gaveUp.signal);
    const life = new AbortController();
    const wire = (): Transport => {
        if (server.transport.kind === 'HTTP') {
            const url = new URL(server.transport.url);
            const ask = localFetch(url, { maxBytes: MESSAGE_MAX_BYTES, onRefusal: (why) => ((watch.refusal ??= why), watch.stop()) });
            return new StreamableHTTPClientTransport(url, {
                // A stream of the server's own is not opened: what it has to say comes with an answer.
                fetch: (to, init) => (init?.method === 'GET' ? Promise.resolve(new Response(null, { status: 405 })) : ask(to, init)),
                reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1_000, maxReconnectionDelay: 1_000, reconnectionDelayGrowFactor: 1 },
            });
        }
        const { argv, environment, memoryMaxBytes } = server.transport;
        const { executable, folder } = place;
        if (!executable || !folder) throw new Error('a server on stdio needs its program and a folder');
        const args = argv.map((a) => (typeof a === 'string' ? a : place.packageFile));
        return new HelperTransport(
            (onOutput) => startHelper({ id: `mcp-${server.key}`, args, environment, memoryMaxBytes, timeMaxMs: SERVER_MAX_MS }, { executable, folder, projectRoot: place.projectRoot }, { signal: life.signal, input: true, onOutput, environment: o.environment }),
            watch,
        );
    };

    const open = async (legacy: boolean): Promise<Desk> => {
        const tasks = new TasksClientExtension();
        const client = new Client(
            { name: 'inkquisitor', version: '1' },
            {
                capabilities: { elicitation: { form: {} } },
                extensions: [tasks],
                versionNegotiation: { mode: server.protocol === 'MODERN' ? { pin: MODERN_PROTOCOL } : legacy ? 'legacy' : 'auto', probe: { timeoutMs: Math.min(PROBE_MAX_MS, o.deadlineMs) } },
                logger: SILENT,
                jsonSchemaValidator: NO_VALIDATOR,
                listMaxPages: LIST_PAGES_MAX,
            },
        );
        const desk: Desk = { client, tasks, watch, asked: null, given: [] };
        client.setRequestHandler('elicitation/create', (request) => answerQuestion(desk, request.params as ElicitRequestFormParams));
        const transport = watched(wire(), watch);
        // The library asks which protocol it is without looking at our signal, so what is under way is closed for it.
        const giveUp = (): void => void transport.close().catch(nothing);
        signal.throwIfAborted();
        signal.addEventListener('abort', giveUp, { once: true });
        try {
            await client.connect(transport, { signal, timeout: o.deadlineMs });
        } catch (err) {
            // Nothing of this copy is left when a second one is started, or when we say that there is no connection.
            await transport.close().catch(nothing);
            throw err;
        } finally {
            signal.removeEventListener('abort', giveUp);
        }
        return desk;
    };

    let desk: Desk | null = null;
    try {
        try {
            desk = await open(server.protocol === 'LEGACY');
        } catch (err) {
            // It ended at a question of the new protocol: one of the old. This copy is spent, so the next is asked as such.
            if (server.protocol !== 'AUTO' || server.transport.kind !== 'STDIO' || signal.aborted || watch.refusal || (err as { code?: unknown }).code !== 'ERA_NEGOTIATION_FAILED') throw err;
            desk = await open(true);
        }
        const { tools } = await desk.client.listTools(undefined, { signal, timeout: o.deadlineMs, cacheMode: 'bypass' });
        if (tools.length > TOOLS_MAX) throw new Error('too many tools');
        if (tools.some((t) => tooLong(t.description ?? '', JSON.stringify(t.inputSchema)))) watch.refusal ??= 'TOO_LARGE';
        if (watch.refusal) throw new Error(watch.refusal);
        const found = toolListSha256(tools);
        if (found !== server.toolListSha256) {
            await desk.client.close().catch(nothing);
            return { state: 'NEEDS_REVIEW', error: adapterError('TOOL_LIST_CHANGED'), toolListSha256: found };
        }
        return { state: 'READY', connection: connectionOf(server, desk, found, tools.filter((t) => server.tools.includes(t.name)), life) };
    } catch (err) {
        const error = errorOf(err, watch, late, o.signal);
        await desk?.client.close().catch(nothing);
        life.abort();
        return failed(error);
    }
}

// ─── One call ──────────────────────────────────────────────────────

interface Desk {
    readonly client: Client;
    readonly tasks: TasksClientExtension;
    readonly watch: Watch;
    /** The question the call under way was stopped by. */
    asked: McpQuestion | null;
    given: readonly McpGiven[];
}

const questionOf = ({ message, requestedSchema }: ElicitRequestFormParams): McpQuestion => {
    const form = canonicalJsonStringify(requestedSchema ?? null);
    return { sha256: sha256Of(JSON.stringify([message, form])), message: seen(message), form: seen(form) };
};
/** What the author said to this very question, or null: they were not asked it yet. */
function answerTo(given: readonly McpGiven[], question: McpQuestion) {
    const said = given.find((g) => g.question === question.sha256);
    return said ? { action: 'accept' as const, content: { ...said.content } } : null;
}

/** The server's name for a long task: sent back as it is, and held to the bound like anything else it says. */
const waiting = (taskId: string): McpAnswer => (tooLong(taskId) ? { state: 'UNKNOWN', reason: 'BAD_ANSWER', detail: 'TOO_LARGE' } : { state: 'WAITING_TOOL', taskId });

/** The author's answer, where this is the question they answered; otherwise the call ends here, and they are asked. */
async function answerQuestion(desk: Desk, params: ElicitRequestFormParams) {
    const question = questionOf(params);
    if (tooLong(question.message.text, question.form.text)) desk.watch.refusal ??= 'TOO_LARGE';
    const answer = answerTo(desk.given, question);
    if (answer) return answer;
    desk.asked ??= question;
    desk.watch.stop();
    throw new Error('the author has not answered this yet');
}

/** Whether a tool may be called: by its own name, and by the name it was given to call. */
export function toolAllowed(server: Pick<McpServer, 'tools' | 'callsByName'>, tool: string, args: Readonly<Record<string, unknown>>): Result<null> {
    if (!server.tools.includes(tool)) return refused('UNSUPPORTED_COMMAND', 'NOT_ALLOWED');
    const inner = server.callsByName && Object.hasOwn(server.callsByName, tool) ? server.callsByName[tool] : null;
    if (!inner) return { ok: true, value: null };
    const name = Object.hasOwn(args, inner.argument) ? args[inner.argument] : undefined;
    return typeof name === 'string' && inner.tools.includes(name) ? { ok: true, value: null } : refused('UNSUPPORTED_COMMAND', 'INNER_NOT_ALLOWED');
}

function connectionOf(server: McpServer, desk: Desk, listed: Sha256, allowedTools: readonly Tool[], life: AbortController): McpConnection {
    const { client, tasks, watch } = desk;
    const failed = (error: AdapterError): McpAnswer => ({ state: 'FAILED', error });
    const unknown = (reason: UnknownReason, detail: string | null = null): McpAnswer => ({ state: 'UNKNOWN', reason, detail });
    let busy = false;

    /** Everything that is sent: one at a time, within its deadline, and over at the first thing that was refused. */
    async function ask(o: McpCallOptions, send: (signal: AbortSignal) => Promise<McpAnswer>): Promise<McpAnswer> {
        if (busy) return failed(adapterError('BUSY'));
        if (watch.listChanged) return failed(adapterError('TOOL_LIST_CHANGED'));
        if (!client.transport) return failed(adapterError('NOT_CONNECTED'));
        if (o.signal.aborted) return failed(adapterError('ABORTED_BEFORE_START'));
        const stopped = new AbortController();
        const { signal, late } = until(o, stopped.signal);
        Object.assign(watch, { refusal: null, stop: () => stopped.abort() });
        Object.assign(desk, { asked: null, given: o.given ?? [] });
        busy = true;
        try {
            const answer = await send(signal);
            // What was asked on the way counts, whatever the server made of our no.
            if (watch.refusal) return unknown('BAD_ANSWER', watch.refusal);
            return desk.asked ? { state: 'WAITING_APPROVAL', question: desk.asked } : answer;
        } catch (err) {
            if (watch.refusal) return unknown('BAD_ANSWER', watch.refusal);
            if (desk.asked) return { state: 'WAITING_APPROVAL', question: desk.asked };
            if (late.aborted && !o.signal.aborted) return unknown('TIMEOUT');
            const { code } = err as { code?: unknown };
            return typeof code === 'number' ? unknown('BAD_ANSWER', String(code)) : unknown('CONNECTION_LOST');
        } finally {
            busy = false;
            watch.stop = nothing;
        }
    }
    function done(result: CallToolResult): McpAnswer {
        const { text, leftOut } = saidIn(result);
        if (tooLong(text)) return unknown('BAD_ANSWER', 'TOO_LARGE');
        return { state: 'DONE', said: seen(text), isError: result.isError === true, leftOut };
    }
    async function ofTask(task: DetailedTask, o: McpCallOptions, signal: AbortSignal): Promise<McpAnswer> {
        const { taskId } = task;
        if (task.status === 'completed') return done(task.result as CallToolResult);
        if (task.status === 'failed' || task.status === 'cancelled') return unknown('BAD_ANSWER', task.status === 'failed' ? 'TASK_FAILED' : 'TASK_CANCELLED');
        if (task.status === 'input_required') {
            const answers: Record<string, NonNullable<ReturnType<typeof answerTo>>> = {};
            for (const [key, request] of Object.entries(task.inputRequests)) {
                const question = questionOf(request.params as ElicitRequestFormParams);
                if (tooLong(question.message.text, question.form.text)) return unknown('BAD_ANSWER', 'TOO_LARGE');
                const answer = answerTo(o.given ?? [], question);
                if (!answer) return { state: 'WAITING_APPROVAL', question };
                answers[key] = answer;
            }
            await tasks.update(taskId, answers as never, { signal, timeout: o.deadlineMs });
        }
        return { state: 'WAITING_TOOL', taskId };
    }

    return {
        toolListSha256: listed,
        tools: allowedTools.map((t) => ({ name: t.name, description: seen(t.description ?? ''), inputSchema: seen(canonicalJsonStringify(t.inputSchema)) })),
        async call(tool, args, o) {
            const allowed = toolAllowed(server, tool, args);
            if (!allowed.ok) return failed(allowed.error);
            const toolDefinition = allowedTools.find((t) => t.name === tool);
            if (!toolDefinition) return failed(adapterError('UNSUPPORTED_COMMAND', 'NOT_ALLOWED'));
            return ask(o, async (signal) => {
                // With the tool as it was reviewed: the headers it asks for go along, and the library never sends the call again
                // after a list it fetched by itself.
                const outcome = await tasks.callTool({ name: tool, arguments: { ...args } }, { signal, timeout: o.deadlineMs, toolDefinition });
                return outcome.kind === 'task' ? waiting(outcome.task.taskId) : done(outcome.result);
            });
        },
        task: (taskId, o) => ask(o, async (signal) => ofTask(await tasks.get(taskId, { signal, timeout: o.deadlineMs }), o, signal)),
        cancelTask: (taskId) => tasks.cancel(taskId, { timeout: CLOSE_MAX_MS }).catch(nothing),
        async close() {
            const { transport } = client;
            if (transport instanceof StreamableHTTPClientTransport && transport.sessionId) await Promise.race([transport.terminateSession().catch(nothing), new Promise((r) => setTimeout(r, CLOSE_MAX_MS).unref())]);
            await client.close().catch(nothing);
            life.abort();
        },
    };
}
