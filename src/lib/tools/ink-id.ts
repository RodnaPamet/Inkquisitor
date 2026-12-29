/**
 * OUR ID FOR A THING WE MADE IN A TOOL (Phase 13.1): the bible element's, or the layout piece's own. Never a name and
 * never a path. An adapter changes only things that carry one. The catalogue and the contract both read it.
 */
import { z } from 'zod';

export const inkIdSchema = z.string().regex(/^[a-z0-9]{8,40}$/);

/** Objects one look at a scene may list. Past it the look says `truncated`, which blocks every write. */
export const SCENE_OBJECTS_MAX = 2_000;
