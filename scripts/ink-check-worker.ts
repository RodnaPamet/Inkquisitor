/**
 * The worker thread that compiles a game's ink source and plays it back (Phase 12.9; `src/lib/game/ink/check.ts` starts it,
 * under a deadline and a memory bound). It is bundled beside the exporter, which alone builds an export.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { checkInkSource, type InkCheckInput } from '../src/lib/game/ink/check-thread';

parentPort?.postMessage(checkInkSource(workerData as InkCheckInput));
