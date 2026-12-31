/**
 * The JSON Schemas published for the tools a game is made in (12.4, D77): each file in docs/game/schemas/ and the function
 * that generates it. `npm run game:schemas` writes them and a test holds the files to it. The asset manifest joined it in
 * 14.1, the level layout in 14.3. The game spec's file names its version since 12.9 froze version 1: a version 2 is a
 * second file beside it, never an edit of this one.
 */
import { assetJsonSchema } from './asset/schema';
import { layoutJsonSchema } from './layout/schema';
import { serialiseSorted } from './spec/build';
import { gameSpecJsonSchema } from './spec/schema';

export const GAME_SCHEMAS_DIR = 'docs/game/schemas';

export const GAME_SCHEMAS: Readonly<Record<string, () => Record<string, unknown>>> = Object.freeze({
    'asset.schema.json': assetJsonSchema,
    'game-spec.v1.schema.json': gameSpecJsonSchema,
    'level-layout.schema.json': layoutJsonSchema,
});

/** The bytes of one published schema. */
export function gameSchemaText(file: string): string {
    const schema = GAME_SCHEMAS[file];
    if (!schema) throw new Error(`no published game schema is called ${file}`);
    return serialiseSorted(schema());
}
