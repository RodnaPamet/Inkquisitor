/**
 * The worker thread that measures one file of an asset, or makes its preview where it is given a folder for it (Phases 14.1
 * and 14.5; `src/lib/game/asset/checks/run.ts` starts it, under a deadline and a memory bound). It is bundled beside the tool
 * host, and with it alone.
 */
import { parentPort, workerData } from 'node:worker_threads';
import { measureFile, showFile, type FileToMeasure, type FileToShow } from '../src/lib/game/asset/checks/worker';

const asked = workerData as FileToMeasure | FileToShow;
void ('folder' in asked ? showFile(asked) : measureFile(asked)).then((answer) => parentPort?.postMessage(answer));
