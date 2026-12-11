/**
 * The web container's environment as Compose builds it (7.4, src/lib/launch/compose-env.ts): the checklist judges
 * CONFIG gates on the env file under deploy/docker-compose.prod.yml's own `environment:`.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { APPLY_TIME_VARIABLES, COMPOSE_FILE, ComposeEnvError, composeServiceEnvironment, containerEnvironment, interpolate } from '@/lib/launch/compose-env';
import { COMPOSE_ENV_FILE_VARIABLES, judgeGate, LAUNCH_GATES, PRODUCTION_EMBEDDING, type ChecklistInputs } from '@/lib/launch/checklist';
import { parseEnvText } from '@/lib/launch/env-file';
import { parseLaunchRecord } from '@/lib/launch/record';
import { fullRecord, passingEnv, passingRepo, TEST_OWNER, TODAY } from '../../helpers/launch';
import { REPO_ROOT } from '../../helpers/repo-files';
import type { EnvRecord } from '@/lib/startup-checks';

const composeText = readFileSync(path.join(REPO_ROOT, COMPOSE_FILE), 'utf8');

function inputs(env: EnvRecord): ChecklistInputs {
    return { today: TODAY, env, repo: passingRepo(), record: parseLaunchRecord(fullRecord(), TODAY, TEST_OWNER), repoPathCommitted: () => true };
}
const gate = (id: string, env: EnvRecord) => judgeGate(LAUNCH_GATES.find((g) => g.id === id)!, inputs(env));

describe('interpolation, as Compose does it', () => {
    it('reads the forms the compose file uses', () => {
        const missing = new Set<string>();
        const vars = { A: 'x', E: '' };
        expect(interpolate('a${A}b $A $$A', vars, missing)).toBe('axb x $A');
        expect(interpolate('${E:-d}|${E-d}|${U-d}|${U:-d}', vars, missing)).toBe('d||d|d');
        expect(interpolate('${A:?need A}', vars, missing)).toBe('x');
        expect(missing.size).toBe(0);
    });

    it('a required variable unset (or empty, with the colon) is missing, by name, and the string is not produced', () => {
        const missing = new Set<string>();
        expect(interpolate('${U:?need U}', {}, missing)).toBeNull();
        expect(interpolate('${E:?need E}', { E: '' }, missing)).toBeNull();
        expect(interpolate('${E?need E}', { E: '' }, missing)).toBe('');
        expect([...missing].sort()).toEqual(['E', 'U']);
    });

    it('refuses a form it does not read, never guessing', () => {
        expect(() => interpolate('${A:+alt}', { A: 'x' }, new Set())).toThrow(ComposeEnvError);
        expect(() => interpolate('a $ b', {}, new Set())).toThrow(ComposeEnvError);
    });
});

describe('the production compose file', () => {
    it('requires exactly COMPOSE_ENV_FILE_VARIABLES of the env file, beside what deploy/apply.sh sets', () => {
        const { missing } = composeServiceEnvironment(composeText, {});
        expect(missing).toEqual([...COMPOSE_ENV_FILE_VARIABLES, ...Object.keys(APPLY_TIME_VARIABLES)].sort());
    });

    it('the deploy env examples hold every variable the compose file requires of them', () => {
        for (const file of ['deploy/env/production.env.example', 'deploy/env/staging.env.example']) {
            const env = parseEnvText(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
            expect([file, containerEnvironment(env, composeText).missing]).toEqual([file, []]);
        }
    });

    it('the web container gets the derived URLs and the production embedding model from the compose file', () => {
        const { env } = containerEnvironment({ POSTGRES_PASSWORD: 'p'.repeat(32), REDIS_PASSWORD: 'r'.repeat(32), DATA_ENCRYPTION_KEY: 'k', AUTH_SECRET: 's', TEI_MODEL_REVISION: 'a'.repeat(40) }, composeText);
        expect(env.DATABASE_URL).toBe(`postgresql://postgres:${'p'.repeat(32)}@pgbouncer:5432/inkquisitor?schema=public`);
        expect(env.REDIS_URL).toBe(`redis://:${'r'.repeat(32)}@redis:6379`);
        expect(env.EMBEDDING_TEI_MODEL).toBe(PRODUCTION_EMBEDDING.model);
        expect(env.EMBEDDING_TEI_DIMENSIONS).toBe(String(PRODUCTION_EMBEDDING.dimensions));
        expect(env.EMBEDDING_TEI_QUERY_PREFIX).toBe(PRODUCTION_EMBEDDING.queryPrefix);
        expect(env.EMBEDDING_TEI_PASSAGE_PREFIX).toBe(PRODUCTION_EMBEDDING.passagePrefix);
    });

    it('the compose file overrides the env file, as `environment:` overrides `env_file:`', () => {
        const env = { ...passingEnv(), EMBEDDING_TEI_MODEL: 'some/other-model', NODE_ENV: 'development' };
        const seen = containerEnvironment(env, composeText).env;
        expect(seen.EMBEDDING_TEI_MODEL).toBe(PRODUCTION_EMBEDDING.model);
        expect(seen.NODE_ENV).toBe('production');
    });

    it('an env file that holds only the secrets and choices passes the embedding and start-up gates once laid under the compose file', () => {
        const only = passingEnv();
        for (const k of ['DATABASE_URL', 'REDIS_URL', 'STORAGE_PROVIDER', 'S3_BUCKET', 'CLAMAV_HOST', 'EMBEDDING_PROVIDER', 'EMBEDDING_TEI_BASE_URL', 'EMBEDDING_TEI_MODEL', 'EMBEDDING_TEI_DIMENSIONS', 'EMBEDDING_TEI_QUERY_PREFIX', 'EMBEDDING_TEI_PASSAGE_PREFIX', 'NODE_ENV']) delete only[k];
        expect(gate('embeddings-production', only).status).toBe('FAIL');
        const seen = containerEnvironment(only, composeText).env;
        for (const id of ['embeddings-production', 'production-starts', 'compose-variables']) expect([id, gate(id, seen).reasons]).toEqual([id, []]);
    });
});

describe('the compose-variables gate', () => {
    it('names each missing variable, a password that is not URL-safe and a revision that is not a commit', () => {
        const env: Record<string, string> = { ...passingEnv(), REDIS_PASSWORD: ['has@and', 'in-it-and-long-enough-0001'].join('/'), TEI_MODEL_REVISION: 'main' };
        delete env.POSTGRES_PASSWORD;
        expect(gate('compose-variables', env).reasons).toEqual([
            { code: 'COMPOSE_VARIABLE_MISSING', detail: 'POSTGRES_PASSWORD' },
            { code: 'COMPOSE_PASSWORD_NOT_URL_SAFE', detail: 'REDIS_PASSWORD' },
            { code: 'TEI_REVISION_NOT_A_COMMIT' },
        ]);
    });
});
