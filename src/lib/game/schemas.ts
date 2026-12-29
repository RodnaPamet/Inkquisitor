/**
 * The JSON Schemas published for the tools a game is made in (12.4, D77): each file in docs/game/schemas/ and the function
 * that generates it. `npm run game:schemas` writes them and a test holds the files to it. The level layout and the asset
 * manifest join this list with their formats (14.1, 14.3).
 */
import { serialiseSorted } from './spec/build';
import { gameSpecJsonSchema } from './spec/schema';

export const GAME_SCHEMAS_DIR = 'docs/game/schemas';

export const GAME_SCHEMAS: Readonly<Record<string, () => Record<string, unknown>>> = Object.freeze({
    'game-spec.schema.json': gameSpecJsonSchema,
});

/** The bytes of one published schema. */
export function gameSchemaText(file: string): string {
    const schema = GAME_SCHEMAS[file];
    if (!schema) throw new Error(`no published game schema is called ${file}`);
    return serialiseSorted(schema());
}
