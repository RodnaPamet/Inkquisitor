/**
 * WHETHER THE TOOLS ARE THERE AT ALL (Phase 13.2): the one question the Engine, Tools and Assets pages, the Layout tab,
 * their routes and the tool host ask. No, and each is the 404 a page that does not exist gets.
 *
 * Both have to hold: tools are released (or this is a test server), and the `GAME` switch is on. The switch alone never
 * closes a game that was made; it does close the tools, which only a game has.
 */
import { isTestServer, type EditionEnvRecord } from '@/lib/edition';
import { TOOLS_RELEASED } from './release';
import { gameSwitchOn } from './switch';

export function toolsOffered(gameSwitch: string | undefined, e: EditionEnvRecord = process.env, released: boolean = TOOLS_RELEASED): boolean {
    return (released || isTestServer(e)) && gameSwitchOn(gameSwitch, e);
}
