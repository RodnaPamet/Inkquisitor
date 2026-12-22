/**
 * The operations page's GitHub seam (2026-12-17), over a fake fetch: no test reaches GitHub. An absent variable is
 * off, and a 404 counts as absent only once the repository's variables answer the token; only `true` is on; a set
 * PATCHes an existing variable and POSTs an absent one (PATCH after a 409 race); every failure is a named code; a
 * run's link is kept only for this repository on github.com; the token goes only in the Authorization header and
 * never into an error; the repository and host are constants.
 */
import {
    createGithubOperations,
    GITHUB_RESPONSE_MAX_BYTES,
    GithubOperationsError,
    safeRunUrl,
    type FetchLike,
} from '@/lib/operations/github-variables';
import { operationsConfigWarnings } from '@/lib/operations/config';
import { isRedactedKey } from '@/lib/observability/redaction';
import { runEventLabel, runOutcomeLabel } from '@/lib/operations/view';

const TOKEN = 'github_pat_TESTONLY0000000000000000000000';

interface Call {
    url: string;
    method: string;
    headers: Record<string, string>;
    body: unknown;
}

function fakeFetch(answers: Array<(call: Call) => Response | Promise<Response>>): { fetch: FetchLike; calls: Call[] } {
    const calls: Call[] = [];
    const fetch: FetchLike = async (url, init) => {
        const call: Call = {
            url,
            method: String(init.method),
            headers: init.headers as Record<string, string>,
            body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        };
        calls.push(call);
        const answer = answers.shift();
        if (!answer) throw new Error(`unexpected call ${call.method} ${url}`);
        return answer(call);
    };
    return { fetch, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const empty = (status: number, headers: Record<string, string> = {}) => () => new Response(null, { status, headers });

async function codeOf(p: Promise<unknown>): Promise<string> {
    try {
        await p;
    } catch (err) {
        expect(err).toBeInstanceOf(GithubOperationsError);
        expect(String((err as Error).message)).not.toContain(TOKEN);
        expect(JSON.stringify(err)).not.toContain(TOKEN);
        return (err as GithubOperationsError).code;
    }
    throw new Error('did not throw');
}

describe('reading the variable', () => {
    it('is off and absent when GitHub answers 404 and the repository\'s variables answer the token', async () => {
        const { fetch, calls } = fakeFetch([empty(404), json(200, { total_count: 0, variables: [] })]);
        await expect(createGithubOperations(TOKEN, fetch).readVariable()).resolves.toEqual({ enabled: false, exists: false });
        expect(calls.map((c) => [c.method, c.url])).toEqual([
            ['GET', 'https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/variables/INJECTION_REDTEAM_ENABLED'],
            ['GET', 'https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/variables?per_page=1'],
        ]);
        for (const call of calls) {
            expect(call.headers).toEqual({
                authorization: `Bearer ${TOKEN}`,
                accept: 'application/vnd.github+json',
                'x-github-api-version': '2022-11-28',
                'user-agent': 'Inkquisitor-Operations',
            });
            expect(call.body).toBeUndefined();
        }
    });

    it('a 404 from a token that cannot reach the repository is its failure, never "absent, off"', async () => {
        // GitHub answers a fine-grained token without access to the repository 404, the variable's GET included: only
        // the repository's own variable list answering tells "not there" from "cannot see".
        const cases: Array<[() => Response, string]> = [
            [empty(404), 'GITHUB_FORBIDDEN'],
            [empty(403), 'GITHUB_FORBIDDEN'],
            [empty(401), 'GITHUB_UNAUTHORIZED'],
            [empty(403, { 'x-ratelimit-remaining': '0' }), 'GITHUB_UNAVAILABLE'],
            [empty(502), 'GITHUB_UNAVAILABLE'],
        ];
        for (const [probe, code] of cases) {
            const { fetch, calls } = fakeFetch([empty(404), probe]);
            expect([code, await codeOf(createGithubOperations(TOKEN, fetch).readVariable())]).toEqual([code, code]);
            expect(calls).toHaveLength(2);
        }
        // A probe that never answers is unavailable too.
        let sent = 0;
        const dropped: FetchLike = async () => {
            sent += 1;
            if (sent === 1) return new Response(null, { status: 404 });
            throw new Error(`socket hang up ${TOKEN}`);
        };
        expect(await codeOf(createGithubOperations(TOKEN, dropped).readVariable())).toBe('GITHUB_UNAVAILABLE');
    });

    it('is on only for exactly true', async () => {
        // Exactly as the workflow compares it (`[ "$ENABLED" != "true" ]`): no trimming, no case folding.
        for (const [value, enabled] of [['true', true], ['false', false], ['TRUE', false], ['yes', false], ['', false], ['true ', false], [' true', false], ['true\n', false]] as const) {
            const { fetch } = fakeFetch([json(200, { name: 'INJECTION_REDTEAM_ENABLED', value })]);
            await expect(createGithubOperations(TOKEN, fetch).readVariable()).resolves.toEqual({ enabled, exists: true });
        }
    });

    it('sends nothing without a token', async () => {
        const { fetch, calls } = fakeFetch([]);
        expect(await codeOf(createGithubOperations(undefined, fetch).readVariable())).toBe('TOKEN_NOT_CONFIGURED');
        expect(await codeOf(createGithubOperations('', fetch).listRuns())).toBe('TOKEN_NOT_CONFIGURED');
        expect(calls).toHaveLength(0);
    });

    it('maps each failure to its code', async () => {
        const cases: Array<[() => Response, string]> = [
            [empty(401), 'GITHUB_UNAUTHORIZED'],
            [empty(403), 'GITHUB_FORBIDDEN'],
            [empty(403, { 'x-ratelimit-remaining': '0' }), 'GITHUB_UNAVAILABLE'],
            [empty(429), 'GITHUB_UNAVAILABLE'],
            // A secondary rate limit: 403 or 429 with retry-after and requests still left in the primary limit.
            [empty(403, { 'retry-after': '60' }), 'GITHUB_UNAVAILABLE'],
            [empty(429, { 'retry-after': '60', 'x-ratelimit-remaining': '4000' }), 'GITHUB_UNAVAILABLE'],
            [empty(403, { 'x-ratelimit-remaining': '4000' }), 'GITHUB_FORBIDDEN'],
            [empty(500), 'GITHUB_UNAVAILABLE'],
            [empty(502), 'GITHUB_UNAVAILABLE'],
            [() => new Response('not json', { status: 200 }), 'GITHUB_UNAVAILABLE'],
            [json(200, { unexpected: true }), 'GITHUB_UNAVAILABLE'],
        ];
        for (const [answer, code] of cases) {
            const { fetch } = fakeFetch([answer]);
            expect([code, await codeOf(createGithubOperations(TOKEN, fetch).readVariable())]).toEqual([code, code]);
        }
    });

    it('a network failure or timeout is unavailable, and its cause is never quoted', async () => {
        const fetch: FetchLike = async () => {
            throw new Error(`connect failed with Bearer ${TOKEN}`);
        };
        expect(await codeOf(createGithubOperations(TOKEN, fetch).readVariable())).toBe('GITHUB_UNAVAILABLE');
    });

    it('follows no redirect and sets a deadline, the 404\'s probe too', async () => {
        const { fetch } = fakeFetch([empty(404), json(200, { total_count: 0, variables: [] })]);
        const inits: RequestInit[] = [];
        await createGithubOperations(TOKEN, async (url, i) => {
            inits.push(i);
            return fetch(url, i);
        }).readVariable();
        expect(inits).toHaveLength(2);
        for (const init of inits) {
            expect(init.redirect).toBe('error');
            expect(init.signal).toBeInstanceOf(AbortSignal);
        }
    });

    it('a body that fails part-way (the deadline after the headers, a dropped socket) is unavailable, with no cause', async () => {
        for (const reason of [new DOMException(`The operation was aborted ${TOKEN}`, 'TimeoutError'), new TypeError(`terminated ${TOKEN}`)]) {
            let sent = false;
            const body = new ReadableStream<Uint8Array>({
                pull(controller) {
                    if (!sent) {
                        sent = true;
                        controller.enqueue(new TextEncoder().encode('{"name":"INJECTION_REDTEAM_ENABLED","va'));
                        return;
                    }
                    controller.error(reason);
                },
            });
            const { fetch } = fakeFetch([() => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })]);
            let caught: unknown;
            try {
                await createGithubOperations(TOKEN, fetch).readVariable();
            } catch (err) {
                caught = err;
            }
            expect(caught).toBeInstanceOf(GithubOperationsError);
            expect((caught as GithubOperationsError).code).toBe('GITHUB_UNAVAILABLE');
            expect((caught as Error).cause).toBeUndefined();
            expect(String((caught as Error).message)).not.toContain(TOKEN);
        }
        // The runs' body too.
        const runsBody = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.error(new TypeError('socket hang up'));
            },
        });
        const runs = fakeFetch([() => new Response(runsBody, { status: 200 })]);
        expect(await codeOf(createGithubOperations(TOKEN, runs.fetch).listRuns())).toBe('GITHUB_UNAVAILABLE');
    });

    it('refuses a body past the bound, declared or streamed', async () => {
        const big = 'x'.repeat(GITHUB_RESPONSE_MAX_BYTES + 10);
        const declared = fakeFetch([() => new Response('{}', { status: 200, headers: { 'content-length': String(GITHUB_RESPONSE_MAX_BYTES + 1) } })]);
        expect(await codeOf(createGithubOperations(TOKEN, declared.fetch).readVariable())).toBe('GITHUB_UNAVAILABLE');
        const streamed = fakeFetch([() => new Response(JSON.stringify({ name: 'x', value: big }), { status: 200 })]);
        expect(await codeOf(createGithubOperations(TOKEN, streamed.fetch).readVariable())).toBe('GITHUB_UNAVAILABLE');
    });
});

describe('setting the variable', () => {
    it('PATCHes a variable that exists', async () => {
        const { fetch, calls } = fakeFetch([empty(204)]);
        await createGithubOperations(TOKEN, fetch).writeVariable(true, true);
        expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
            ['PATCH', 'https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/variables/INJECTION_REDTEAM_ENABLED', { name: 'INJECTION_REDTEAM_ENABLED', value: 'true' }],
        ]);
        expect(calls[0].headers['content-type']).toBe('application/json');
    });

    it('POSTs a variable that does not exist', async () => {
        const { fetch, calls } = fakeFetch([empty(201)]);
        await createGithubOperations(TOKEN, fetch).writeVariable(false, false);
        expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
            ['POST', 'https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/variables', { name: 'INJECTION_REDTEAM_ENABLED', value: 'false' }],
        ]);
    });

    it('PATCHes after a POST that lost a race (409)', async () => {
        const { fetch, calls } = fakeFetch([empty(409), empty(204)]);
        await createGithubOperations(TOKEN, fetch).writeVariable(true, false);
        expect(calls.map((c) => c.method)).toEqual(['POST', 'PATCH']);
    });

    it('a refused write is a named failure', async () => {
        const patch = fakeFetch([empty(403)]);
        expect(await codeOf(createGithubOperations(TOKEN, patch.fetch).writeVariable(true, true))).toBe('GITHUB_FORBIDDEN');
        const post = fakeFetch([empty(404)]);
        expect(await codeOf(createGithubOperations(TOKEN, post.fetch).writeVariable(true, false))).toBe('GITHUB_FORBIDDEN');
        const unauthorised = fakeFetch([empty(401)]);
        expect(await codeOf(createGithubOperations(TOKEN, unauthorised.fetch).writeVariable(false, true))).toBe('GITHUB_UNAUTHORIZED');
    });
});

describe('listing the runs', () => {
    const run = (over: Record<string, unknown> = {}) => ({
        id: 1,
        event: 'schedule',
        status: 'completed',
        conclusion: 'success',
        created_at: '2026-12-16T01:23:05Z',
        html_url: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/1',
        repository: { full_name: 'RodnaPamet/Inkquisitor' },
        ...over,
    });

    it('reads the five newest, and only the named fields', async () => {
        const { fetch, calls } = fakeFetch([json(200, { total_count: 7, workflow_runs: [run(), run({ event: 'workflow_dispatch', status: 'in_progress', conclusion: null })] })]);
        const runs = await createGithubOperations(TOKEN, fetch).listRuns();
        expect(calls[0].url).toBe('https://api.github.com/repos/RodnaPamet/Inkquisitor/actions/workflows/injection-redteam.yml/runs?per_page=5');
        expect(runs).toEqual([
            { event: 'schedule', status: 'completed', conclusion: 'success', createdAt: '2026-12-16T01:23:05.000Z', htmlUrl: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/1' },
            { event: 'workflow_dispatch', status: 'in_progress', conclusion: null, createdAt: '2026-12-16T01:23:05.000Z', htmlUrl: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/1' },
        ]);
        expect(Object.keys(runs[0]).sort()).toEqual(['conclusion', 'createdAt', 'event', 'htmlUrl', 'status']);
    });

    it('never returns more than five, and drops a run it cannot read', async () => {
        const many = Array.from({ length: 9 }, () => run());
        many.splice(1, 0, run({ created_at: 'not a date' }));
        const { fetch } = fakeFetch([json(200, { workflow_runs: many })]);
        expect(await createGithubOperations(TOKEN, fetch).listRuns()).toHaveLength(5);
    });

    it('blanks a link that is not this repository on github.com, and a word it does not expect', async () => {
        const { fetch } = fakeFetch([json(200, { workflow_runs: [run({ html_url: 'https://evil.example/RodnaPamet/Inkquisitor/actions/runs/1', status: '<b>', event: 'push; rm' })] })]);
        const [only] = await createGithubOperations(TOKEN, fetch).listRuns();
        expect(only.htmlUrl).toBeNull();
        expect(only.status).toBeNull();
        expect(only.event).toBe('other');
    });

    it('a workflow the token cannot reach is a named failure', async () => {
        const { fetch } = fakeFetch([empty(404)]);
        expect(await codeOf(createGithubOperations(TOKEN, fetch).listRuns())).toBe('GITHUB_FORBIDDEN');
    });
});

describe('safeRunUrl', () => {
    it.each([
        ['https://github.com/RodnaPamet/Inkquisitor/actions/runs/42', 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/42'],
        ['http://github.com/RodnaPamet/Inkquisitor/actions/runs/42', null],
        ['https://github.com.evil.example/RodnaPamet/Inkquisitor/actions/runs/42', null],
        ['https://user:pw@github.com/RodnaPamet/Inkquisitor/actions/runs/42', null],
        ['https://github.com:8443/RodnaPamet/Inkquisitor/actions/runs/42', null],
        ['https://github.com/someone-else/Inkquisitor/actions/runs/42', null],
        ['https://github.com/RodnaPamet/InkquisitorX/actions/runs/42', null],
        ['javascript:alert(1)', null],
        ['/RodnaPamet/Inkquisitor/actions/runs/42', null],
        [42, null],
        [null, null],
    ])('%s → %s', (raw, expected) => {
        expect(safeRunUrl(raw)).toBe(expected);
    });
});

describe('the settings around it', () => {
    it('warns when one of the pair is set without the other, naming no value', () => {
        expect(operationsConfigWarnings({})).toEqual([]);
        expect(operationsConfigWarnings({ OPERATOR_WORKSPACE_ID: 'c' + '0'.repeat(24), GITHUB_OPERATIONS_TOKEN: TOKEN })).toEqual([]);
        const tokenOnly = operationsConfigWarnings({ GITHUB_OPERATIONS_TOKEN: TOKEN });
        expect(tokenOnly).toHaveLength(1);
        expect(tokenOnly[0]).toContain('OPERATOR_WORKSPACE_ID');
        expect(tokenOnly[0]).not.toContain(TOKEN);
        const idOnly = operationsConfigWarnings({ OPERATOR_WORKSPACE_ID: 'c' + '0'.repeat(24) });
        expect(idOnly).toHaveLength(1);
        expect(idOnly[0]).toContain('GITHUB_OPERATIONS_TOKEN');
    });

    it('the token variable is redacted from log lines by name', () => {
        expect(isRedactedKey('GITHUB_OPERATIONS_TOKEN')).toBe(true);
        expect(isRedactedKey('githubOperationsToken')).toBe(true);
    });

    it('words a run by its event and state', () => {
        expect(runEventLabel({ event: 'schedule' })).toBe('SCHEDULE');
        expect(runEventLabel({ event: 'workflow_dispatch' })).toBe('DISPATCH');
        expect(runEventLabel({ event: 'push' })).toBe('OTHER');
        expect(runOutcomeLabel({ status: 'queued', conclusion: null })).toBe('QUEUED');
        expect(runOutcomeLabel({ status: 'in_progress', conclusion: null })).toBe('IN_PROGRESS');
        expect(runOutcomeLabel({ status: 'completed', conclusion: 'success' })).toBe('SUCCESS');
        expect(runOutcomeLabel({ status: 'completed', conclusion: 'timed_out' })).toBe('FAILURE');
        expect(runOutcomeLabel({ status: 'completed', conclusion: 'cancelled' })).toBe('CANCELLED');
        expect(runOutcomeLabel({ status: 'completed', conclusion: 'skipped' })).toBe('SKIPPED');
        expect(runOutcomeLabel({ status: 'completed', conclusion: 'neutral' })).toBe('OTHER');
    });
});
