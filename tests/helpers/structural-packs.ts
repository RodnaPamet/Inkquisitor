/**
 * A copy of the shipped packs with every evaluation record replaced by the
 * structural generator's, as `npm run packs:evaluate` writes it. Since
 * 2026-12-18 the shipped records are a real model's, so a test about what the
 * mount gate does with a STRUCTURAL record (production refuses it; development
 * and test accept it; pins name it) builds this copy rather than relying on
 * what happens to be committed.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { getPacks, loadPacks, PACKS_DIR, PACK_RECORD_FILE, type PackRegistry } from '@/lib/interview/packs';
import { evaluatePack } from '@/lib/interview/pack-evaluation';
import { structuralGenerator, STRUCTURAL_GENERATOR_ID } from '@/lib/interview/evals/structural-generator';

export interface StructuralPacks {
    dir: string;
    registry: PackRegistry;
    /** Remove the copy (call from `afterAll`). */
    remove(): void;
}

/** The shipped packs, copied, with `names` (every pack by default) holding a structural record. */
export async function structuralPacks(names?: readonly string[]): Promise<StructuralPacks> {
    const shipped = getPacks();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ink-structural-packs-'));
    fs.cpSync(PACKS_DIR, dir, { recursive: true });
    for (const name of names ?? Object.keys(shipped.files)) {
        const { record } = await evaluatePack(shipped, name, structuralGenerator(), { kind: 'structural', id: STRUCTURAL_GENERATOR_ID }, new Date(0));
        fs.writeFileSync(path.join(dir, shipped.files[name].dir, PACK_RECORD_FILE), JSON.stringify(record, null, 2) + '\n');
    }
    return { dir, registry: loadPacks(dir), remove: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
