/**
 * The operator's switch for the nightly injection red-team (owner decisions, 2026-12-17), against a real PostgreSQL:
 * the usecase's gate and its audit row. GitHub is a fake seam (`deps.github`); no test reaches GitHub.
 *
 *   - only a full OWNER of `OPERATOR_WORKSPACE_ID` reads or sets it; an OWNER of any other workspace, or of every
 *     workspace while the variable is unset, is answered 404 (never a 403 that says the feature exists);
 *   - an EDITOR, a READER and every collaborator kind of the operator's workspace are refused 403 with AUTHZ_DENIED;
 *   - a change writes the variable, then one OPERATIONS_INJECTION_REDTEAM_SET row naming `{ enabled }` and nothing
 *     else; an unchanged value writes nothing and audits nothing; a GitHub failure is a 503 naming its code, with
 *     no row.
 */
import { randomBytes } from 'node:crypto';
import { prisma } from '@/lib/db';
import { runWithoutRls } from '@/lib/db/rls-middleware';
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { COLLABORATOR_KINDS, COLLABORATOR_ROLE } from '@/lib/collaboration/vocabulary';
import { memberContext } from '@/app-layer/member-context';
import { getInjectionRedteam, isOperatorContext, operationsFailureOf, setInjectionRedteam } from '@/app-layer/usecases/operations';
import { GithubOperationsError, type GithubOperations, type VariableState } from '@/lib/operations/github-variables';
import type { WorkflowRunView } from '@/lib/operations/view';
import { addMember, createAccount, createBareUser, workspaceCtx } from '../helpers/workspaces';

afterAll(() => prisma.$disconnect());

const RUN: WorkflowRunView = { event: 'schedule', status: 'completed', conclusion: 'success', createdAt: '2026-12-16T01:23:05.000Z', htmlUrl: 'https://github.com/RodnaPamet/Inkquisitor/actions/runs/1' };

function fakeGithub(initial: VariableState, fail: GithubOperationsError | null = null): GithubOperations & { writes: Array<[boolean, boolean]>; state: VariableState } {
    const fake = {
        state: { ...initial },
        writes: [] as Array<[boolean, boolean]>,
        async readVariable() {
            if (fail) throw fail;
            return { ...fake.state };
        },
        async writeVariable(enabled: boolean, exists: boolean) {
            fake.writes.push([enabled, exists]);
            fake.state = { enabled, exists: true };
        },
        async listRuns() {
            return [RUN];
        },
    };
    return fake;
}

const previous = process.env.OPERATOR_WORKSPACE_ID;
afterEach(() => {
    if (previous === undefined) delete process.env.OPERATOR_WORKSPACE_ID;
    else process.env.OPERATOR_WORKSPACE_ID = previous;
});

async function rows(workspaceId: string, action: string) {
    return runWithoutRls({ reason: 'test' }, (db) => db.auditLog.findMany({ where: { workspaceId, action }, select: { detailsJson: true, actorUserId: true }, take: 10 }));
}

describe('the operator gate', () => {
    it('the operator workspace\'s OWNER reads the switch and its runs', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const ctx = workspaceCtx(account);
        expect(isOperatorContext(ctx)).toBe(true);
        await expect(getInjectionRedteam(ctx, { github: fakeGithub({ enabled: true, exists: true }) })).resolves.toEqual({ enabled: true, runs: [RUN] });
    });

    it('an OWNER of another workspace is answered 404, and so is every OWNER while no workspace is named', async () => {
        const operator = await createAccount();
        const other = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = operator.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        await expect(getInjectionRedteam(workspaceCtx(other), { github })).rejects.toBeInstanceOf(NotFoundError);
        await expect(setInjectionRedteam(workspaceCtx(other), { enabled: true }, { github })).rejects.toBeInstanceOf(NotFoundError);
        expect(isOperatorContext(workspaceCtx(other))).toBe(false);

        delete process.env.OPERATOR_WORKSPACE_ID;
        await expect(getInjectionRedteam(workspaceCtx(operator), { github })).rejects.toBeInstanceOf(NotFoundError);
        expect(isOperatorContext(workspaceCtx(operator))).toBe(false);
        expect(github.writes).toEqual([]);
    });

    it('an EDITOR, a READER and every collaborator of the operator workspace are refused 403 with AUTHZ_DENIED', async () => {
        const operator = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = operator.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        const people: Array<ReturnType<typeof workspaceCtx>> = [];
        for (const role of ['EDITOR', 'READER'] as const) {
            const user = await createBareUser();
            await addMember(operator.workspaceId, user.id, role);
            people.push(workspaceCtx({ userId: user.id, workspaceId: operator.workspaceId, workspaceSlug: operator.workspaceSlug }, role));
        }
        for (const kind of COLLABORATOR_KINDS) {
            const user = await createBareUser();
            await prisma.workspaceMembership.create({ data: { workspaceId: operator.workspaceId, userId: user.id, role: COLLABORATOR_ROLE[kind], collaboratorKind: kind } });
            people.push(
                memberContext(
                    { requestId: `test-${randomBytes(4).toString('hex')}`, userId: user.id, workspaceId: operator.workspaceId, workspaceSlug: operator.workspaceSlug },
                    { role: COLLABORATOR_ROLE[kind], collaboratorKind: kind, bookGrants: [] },
                ),
            );
        }
        for (const ctx of people) {
            expect(isOperatorContext(ctx)).toBe(false);
            const before = (await rows(operator.workspaceId, 'AUTHZ_DENIED')).filter((r) => r.actorUserId === ctx.userId).length;
            await expect(setInjectionRedteam(ctx, { enabled: true }, { github })).rejects.toBeInstanceOf(ForbiddenError);
            expect((await rows(operator.workspaceId, 'AUTHZ_DENIED')).filter((r) => r.actorUserId === ctx.userId).length).toBe(before + 1);
        }
        expect(github.writes).toEqual([]);
    });
});

describe('setting the switch', () => {
    it('a change writes the variable, then audits { enabled } alone; unchanged writes and audits nothing', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const ctx = workspaceCtx(account);
        const github = fakeGithub({ enabled: false, exists: false });

        // Off and absent, asked off: nothing.
        await expect(setInjectionRedteam(ctx, { enabled: false }, { github })).resolves.toEqual({ enabled: false, runs: [RUN] });
        expect(github.writes).toEqual([]);
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);

        // On: POSTed (absent), one row.
        await expect(setInjectionRedteam(ctx, { enabled: true }, { github })).resolves.toEqual({ enabled: true, runs: [RUN] });
        expect(github.writes).toEqual([[true, false]]);
        expect((await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson)).toEqual([{ enabled: true }]);

        // On again: nothing more.
        await setInjectionRedteam(ctx, { enabled: true }, { github });
        expect(github.writes).toEqual([[true, false]]);

        // Off: PATCHed (exists), a second row.
        await setInjectionRedteam(ctx, { enabled: false }, { github });
        expect(github.writes).toEqual([[true, false], [false, true]]);
        const audited = (await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).map((r) => r.detailsJson);
        expect(audited).toHaveLength(2);
        expect(audited).toEqual(expect.arrayContaining([{ enabled: true }, { enabled: false }]));
    });

    it('refuses a body that is not exactly { enabled: boolean }', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const github = fakeGithub({ enabled: false, exists: false });
        for (const body of [{}, { enabled: 'true' }, { enabled: true, extra: 1 }, null]) {
            await expect(setInjectionRedteam(workspaceCtx(account), body, { github })).rejects.toThrow();
        }
        expect(github.writes).toEqual([]);
    });

    it('a GitHub failure is a 503 naming its code, and nothing is audited', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        for (const code of ['TOKEN_NOT_CONFIGURED', 'GITHUB_UNAUTHORIZED', 'GITHUB_FORBIDDEN', 'GITHUB_UNAVAILABLE'] as const) {
            const github = fakeGithub({ enabled: false, exists: false }, new GithubOperationsError(code));
            const err = await setInjectionRedteam(workspaceCtx(account), { enabled: true }, { github }).catch((e: unknown) => e);
            expect(err).toBeInstanceOf(ServiceUnavailableError);
            expect(operationsFailureOf(err)).toBe(code);
            expect(github.writes).toEqual([]);
        }
        expect(await rows(account.workspaceId, 'OPERATIONS_INJECTION_REDTEAM_SET')).toEqual([]);
    });

    it('with no token configured, the real seam sends nothing and answers TOKEN_NOT_CONFIGURED', async () => {
        const account = await createAccount();
        process.env.OPERATOR_WORKSPACE_ID = account.workspaceId;
        const token = process.env.GITHUB_OPERATIONS_TOKEN;
        delete process.env.GITHUB_OPERATIONS_TOKEN;
        const fetchSpy = jest.spyOn(globalThis, 'fetch');
        try {
            const err = await getInjectionRedteam(workspaceCtx(account)).catch((e: unknown) => e);
            expect(operationsFailureOf(err)).toBe('TOKEN_NOT_CONFIGURED');
            expect(fetchSpy).not.toHaveBeenCalled();
        } finally {
            fetchSpy.mockRestore();
            if (token !== undefined) process.env.GITHUB_OPERATIONS_TOKEN = token;
        }
    });
});
