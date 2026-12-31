/**
 * WHETHER STUDYING A GAME IS THERE AT ALL (Phase 17.1; D81, D82): the one question every route and page of Phase 17
 * asks. No, and each is the 404 a page that does not exist gets. Yes when studies are released
 * (`GAME_STUDIES_RELEASED`), or on a test server.
 *
 * WHERE EVIDENCE MAY BE KEPT is another question (`evidenceKeptHere`): only where the edition keeps it, which is the
 * author's own computer. A hosted server that offers the routes (a test server does) still refuses every write
 * `STUDY_LOCAL_ONLY`, so its evidence tables stay empty and no backup of it ever holds a row.
 */
import { capabilities, isTestServer, type EditionEnvRecord } from '@/lib/edition';
import { GAME_STUDIES_RELEASED } from './release';

export function studiesOffered(e: EditionEnvRecord = process.env, released: boolean = GAME_STUDIES_RELEASED): boolean {
    return released || isTestServer(e);
}

/** Whether this edition keeps evidence of a studied game. */
export function evidenceKeptHere(e: EditionEnvRecord = process.env): boolean {
    return capabilities(e).evidence;
}
