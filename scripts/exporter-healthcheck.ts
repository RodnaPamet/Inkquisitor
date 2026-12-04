/**
 * Container healthcheck for the exporter (Phase 6.2): exit 0 when the EXPORTER's heartbeat key exists (a job on the
 * export queue — at least its two-minutely heartbeat — completed within the key's TTL), 1 otherwise. Bundled to
 * dist/exporter-healthcheck.mjs.
 *
 *   healthcheck: ["CMD", "node", "dist/exporter-healthcheck.mjs"]
 */
import { createRedisClient } from '../src/lib/redis';
import { EXPORTER_HEARTBEAT_KEY, isWorkerHealthy } from '../src/app-layer/jobs/heartbeat';

async function main(): Promise<number> {
    const client = createRedisClient(undefined, 'inkquisitor-exporter-healthcheck');
    const timer = setTimeout(() => process.exit(1), 5_000);
    try {
        return (await isWorkerHealthy(client, EXPORTER_HEARTBEAT_KEY)) ? 0 : 1;
    } finally {
        clearTimeout(timer);
        client.disconnect();
    }
}

main().then(
    (code) => process.exit(code),
    () => process.exit(1),
);
