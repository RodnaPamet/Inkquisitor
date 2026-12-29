/**
 * `npm run game:schemas` — write the JSON Schemas of the files a game's tools read (12.4) from the Zod schemas the product
 * itself holds, into docs/game/schemas/. Never edit one by hand: `tests/unit/game/spec-schema.test.ts` fails while a file
 * differs from what this writes. Another file format joins `GAME_SCHEMAS` (src/lib/game/schemas.ts).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GAME_SCHEMAS, GAME_SCHEMAS_DIR, gameSchemaText } from '../src/lib/game/schemas';

const dir = path.resolve(__dirname, '..', GAME_SCHEMAS_DIR);
fs.mkdirSync(dir, { recursive: true });
for (const file of Object.keys(GAME_SCHEMAS)) {
    fs.writeFileSync(path.join(dir, file), gameSchemaText(file));
    process.stdout.write(`${GAME_SCHEMAS_DIR}/${file}\n`);
}
