import { createEnv } from '@t3-oss/env-nextjs';
import { serverEnvSchema } from '@/env-schema';

/**
 * THE SERVER-SIDE ENVIRONMENT.
 *
 * Every server variable the application reads is declared in
 * `src/env-schema.ts` and named in `runtimeEnv` here, and code reads `env.X`,
 * never `process.env.X`. A variable is added in the same change as the first
 * code that reads it.
 *
 * NEVER import this module from a `'use client'` file. A server variable's
 * VALUE never reaches a browser (t3-env throws on a server key read on the
 * client), but its SCHEMA is ordinary module code, so anything `next build`
 * bundles for the client would carry every key name in this file and in
 * `src/env-schema.ts`. Client
 * code imports `@/env-client`, which holds the `NEXT_PUBLIC_` variables.
 * `tests/guards/client-reachable-modules-import-no-server-env.test.ts` holds
 * this over the whole client import graph, and `scripts/check-build.js` over
 * the built client chunks.
 *
 * Every variable read here is listed in `.env.example`;
 * `tests/unit/env-example.test.ts` fails when one is missing.
 *
 * The variables and their rules are `serverEnvSchema` (src/env-schema.ts),
 * a module with no side effects: the launch checklist judges a production env
 * file by the same schema, so the two cannot disagree (audit A-93).
 */
export const env = createEnv({
    // The schema itself (src/env-schema.ts): side-effect free, so the launch checklist judges an env file by it too.
    server: serverEnvSchema(process.env),

    /**
     * Client variables live in src/env-client.ts. This module declares none.
     */
    client: {},

    /**
     * Destructured by hand: process.env cannot be spread in the edge runtime.
     */
    runtimeEnv: {
        NODE_ENV: process.env.NODE_ENV,
        INKQUISITOR_EDITION: process.env.INKQUISITOR_EDITION,
        INKQUISITOR_LOCAL_TEST_LANE: process.env.INKQUISITOR_LOCAL_TEST_LANE,
        INKQUISITOR_PACKAGED: process.env.INKQUISITOR_PACKAGED,
        DATABASE_URL: process.env.DATABASE_URL,
        APP_URL: process.env.APP_URL,
        AUTH_SECRET: process.env.AUTH_SECRET,
        NEXTAUTH_URL: process.env.NEXTAUTH_URL,
        GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
        GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
        MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID,
        MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET,
        APPLE_CLIENT_ID: process.env.APPLE_CLIENT_ID,
        APPLE_TEAM_ID: process.env.APPLE_TEAM_ID,
        APPLE_KEY_ID: process.env.APPLE_KEY_ID,
        APPLE_PRIVATE_KEY: process.env.APPLE_PRIVATE_KEY,
        AUTH_TEST_SIGN_IN: process.env.AUTH_TEST_SIGN_IN,
        PROSE_CHECKS: process.env.PROSE_CHECKS,
        EMAILS: process.env.EMAILS,
        PROSE_REVIEW: process.env.PROSE_REVIEW,
        GAME: process.env.GAME,
        PATTERNS: process.env.PATTERNS,
        PATTERN_CATALOGUE_REVIEW: process.env.PATTERN_CATALOGUE_REVIEW,
        DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
        LOG_LEVEL: process.env.LOG_LEVEL,
        OTEL_ENABLED: process.env.OTEL_ENABLED,
        OTEL_SERVICE_NAME: process.env.OTEL_SERVICE_NAME,
        OTEL_EXPORTER_OTLP_ENDPOINT: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
        SENTRY_DSN: process.env.SENTRY_DSN,
        SENTRY_ENVIRONMENT: process.env.SENTRY_ENVIRONMENT,
        SENTRY_TRACES_SAMPLE_RATE: process.env.SENTRY_TRACES_SAMPLE_RATE,
        REDIS_URL: process.env.REDIS_URL,
        RATE_LIMIT_ENABLED: process.env.RATE_LIMIT_ENABLED,
        RATE_LIMIT_MODE: process.env.RATE_LIMIT_MODE,
        UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
        UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
        TRUSTED_PROXY_HOPS: process.env.TRUSTED_PROXY_HOPS,
        STORAGE_PROVIDER: process.env.STORAGE_PROVIDER,
        FILE_STORAGE_ROOT: process.env.FILE_STORAGE_ROOT,
        FILE_MAX_SIZE_BYTES: process.env.FILE_MAX_SIZE_BYTES,
        FILE_ALLOWED_MIME: process.env.FILE_ALLOWED_MIME,
        S3_BUCKET: process.env.S3_BUCKET,
        S3_REGION: process.env.S3_REGION,
        S3_ENDPOINT: process.env.S3_ENDPOINT,
        S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
        S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
        AV_SCAN_MODE: process.env.AV_SCAN_MODE,
        CLAMAV_HOST: process.env.CLAMAV_HOST,
        EXPORT_CHROMIUM_PATH: process.env.EXPORT_CHROMIUM_PATH,
        EPUBCHECK_JAR: process.env.EPUBCHECK_JAR,
        EPUBCHECK_JAVA: process.env.EPUBCHECK_JAVA,
        EXPORT_FONTS_DIR: process.env.EXPORT_FONTS_DIR,
        EXPORT_SANDBOX: process.env.EXPORT_SANDBOX,
        EXPORT_BWRAP_PATH: process.env.EXPORT_BWRAP_PATH,
        PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
        EMBEDDING_PROVIDER: process.env.EMBEDDING_PROVIDER,
        EMBEDDING_TEI_BASE_URL: process.env.EMBEDDING_TEI_BASE_URL,
        EMBEDDING_TEI_MODEL: process.env.EMBEDDING_TEI_MODEL,
        EMBEDDING_TEI_DIMENSIONS: process.env.EMBEDDING_TEI_DIMENSIONS,
        EMBEDDING_TEI_QUERY_PREFIX: process.env.EMBEDDING_TEI_QUERY_PREFIX,
        EMBEDDING_TEI_PASSAGE_PREFIX: process.env.EMBEDDING_TEI_PASSAGE_PREFIX,
        DEDUPE_COSINE_THRESHOLDS: process.env.DEDUPE_COSINE_THRESHOLDS,
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
        AI_RETENTION_MODE: process.env.AI_RETENTION_MODE,
        ANTHROPIC_ZDR_CONFIRMED: process.env.ANTHROPIC_ZDR_CONFIRMED,
        ANTHROPIC_WORKSPACE_ID: process.env.ANTHROPIC_WORKSPACE_ID,
        ANTHROPIC_CUSTOM_HEADERS: process.env.ANTHROPIC_CUSTOM_HEADERS,
        AI_DISABLED: process.env.AI_DISABLED,
        AI_MODEL_STUB: process.env.AI_MODEL_STUB,
        AI_MODEL_STUB_LATENCY_MS: process.env.AI_MODEL_STUB_LATENCY_MS,
        AI_MONTHLY_CEILING_USD_DEFAULT: process.env.AI_MONTHLY_CEILING_USD_DEFAULT,
        AI_CALL_LOG_RETENTION_DAYS: process.env.AI_CALL_LOG_RETENTION_DAYS,
        AI_MODEL_FAST: process.env.AI_MODEL_FAST,
        AI_MODEL_BALANCED: process.env.AI_MODEL_BALANCED,
        AI_MODEL_DEEP: process.env.AI_MODEL_DEEP,
        STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
        STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
        STRIPE_PRICE_AUTHOR: process.env.STRIPE_PRICE_AUTHOR,
        STRIPE_PRICE_PRO: process.env.STRIPE_PRICE_PRO,
        OPERATOR_WORKSPACE_ID: process.env.OPERATOR_WORKSPACE_ID,
        GITHUB_OPERATIONS_TOKEN: process.env.GITHUB_OPERATIONS_TOKEN,
        SMTP_HOST: process.env.SMTP_HOST,
        SMTP_PORT: process.env.SMTP_PORT,
        SMTP_USER: process.env.SMTP_USER,
        SMTP_PASS: process.env.SMTP_PASS,
        SMTP_FROM: process.env.SMTP_FROM,
    },

    /**
     * `SKIP_ENV_VALIDATION=1` skips validation. Used by `next build` in CI and
     * the Docker builder, where the real values are provided at run time, and
     * by Jest.
     */
    skipValidation: !!process.env.SKIP_ENV_VALIDATION,

    /**
     * Compose and shell defaults produce empty strings rather than absent
     * variables (`"${VAR:-}"`), so an empty value is treated as unset.
     */
    emptyStringAsUndefined: true,
});
