/**
 * `npm run legal:sub-processors` — rewrite the public sub-processor list's block in docs/sub-processors.md from its one
 * source of truth (`SUB_PROCESSORS` and the catalogue's `legal.subProcessors` words; Phase 7.4). The block is what the
 * public page `/sub-processors` shows; `tests/unit/legal/sub-processors.test.ts` fails while the two differ.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderSubProcessorsMarkdown, withSubProcessorsBlock } from '../src/lib/legal/sub-processors';

const root = path.resolve(__dirname, '..');
const messages = JSON.parse(fs.readFileSync(path.join(root, 'messages/en.json'), 'utf8')) as Record<string, unknown>;
const lookup = (key: string): string | undefined => {
    const value = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);
    return typeof value === 'string' ? value : undefined;
};
const docPath = path.join(root, 'docs/sub-processors.md');
const doc = fs.readFileSync(docPath, 'utf8');
const next = withSubProcessorsBlock(doc, renderSubProcessorsMarkdown(lookup));
if (next !== doc) fs.writeFileSync(docPath, next);
process.stdout.write(next === doc ? 'docs/sub-processors.md: the public list is current\n' : 'docs/sub-processors.md: the public list was rewritten\n');
