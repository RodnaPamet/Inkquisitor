/**
 * The worker thread that measures one file of an asset (Phase 14.1; `src/lib/game/asset/checks/run.ts` starts it, under a
 * deadline and a memory bound). It is bundled beside the tool host, and with it alone.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { measureFile, type FileToMeasure } from '../src/lib/game/asset/checks/worker';

measureFile(workerData as FileToMeasure).then((measured) => parentPort?.postMessage(measured));
