/**
 * What a book's prose checks run under (Phase 5.2, D34): its compiled style
 * sheet (`pickStyleSheetElement` → `compileStyleSheet`) and, since the D37
 * addendum (decision A), each PART SHEET (`partSheetElement`: a STYLE element
 * scoped to one part, over the parts it names) — a scene is read under its
 * part's sheet when it has one (`sheetFor`), else the whole-book sheet; its
 * inclusive-language switch, and its character names. Read by the job (`prose-check-run.ts`) and
 * by the reads (`prose-checks.ts`), so a read's status is judged against the
 * same configuration a check stores. Loads no rule code: the route handlers
 * that import it carry no retext or write-good.
 */
import { ProseCheckRepository } from '@/app-layer/repositories/prose-check.repository';
import type { PrismaTx } from '@/lib/db/rls-middleware';
import { decodeFieldValue, type FieldValue } from '@/lib/bible/field-values';
import { compileStyleSheet, EMPTY_STYLE_SHEET, partSheetElement, pickStyleSheetElement, type CompiledStyleSheet } from '@/lib/prose-checks/style-sheet';
import { PROSE_CHARACTER_NAMES_MAX, PROSE_RULE_IDS, proseRuleShown, type ProseRuleId } from '@/lib/prose-checks/vocabulary';

/** Style elements a book is read for (its sheet is one of them). */
const STYLE_ELEMENTS_READ = 50;
/** Part-sheet links a book is read for (a book has few parts; the oldest first). */
const STYLE_PART_LINKS_READ = 500;

export interface BookCheckSetup {
    /** The whole-book sheet. */
    sheet: CompiledStyleSheet;
    /** The sheet element's name (shown in the settings), or null. */
    styleName: string | null;
    /** The sheet a scene in `partId` is read under: its part sheet, else the whole-book sheet (the D37 addendum A). */
    sheetFor: (partId: string | null) => CompiledStyleSheet;
    /** The STYLE elements scoped to one part, oldest first, with the parts they name (live or deleted). */
    partSheets: Array<{ elementId: string; name: string; partIds: string[]; deletedPartIds: string[] }>;
    alexEnabled: boolean;
    /** The rules whose notes the book shows (on, opted in, the inclusive-language switch): a note of another is handled (6.H-a, #83). */
    shownRules: ProseRuleId[];
    characters: Array<{ id: string; name: string }>;
}

export async function readBookCheckSetup(db: PrismaTx, workspaceId: string, bookId: string): Promise<BookCheckSetup> {
    const styles = await ProseCheckRepository.styleElements(db, workspaceId, bookId, STYLE_ELEMENTS_READ);
    const rows = styles.map((e) => {
        const fields: Record<string, FieldValue> = {};
        for (const f of e.fields) {
            try {
                fields[f.key] = decodeFieldValue(f.value);
            } catch {
                // A value that does not decode is left out (the sheet reads it as unset).
            }
        }
        return { id: e.id, name: e.name, createdAt: e.createdAt, fields };
    });
    const picked = pickStyleSheetElement(rows);
    const links = await ProseCheckRepository.stylePartLinks(db, workspaceId, bookId, STYLE_PART_LINKS_READ);
    const settings = await ProseCheckRepository.findSettings(db, workspaceId, bookId);
    const characters = await ProseCheckRepository.characterNames(db, workspaceId, bookId, PROSE_CHARACTER_NAMES_MAX);
    const whole = picked ? compileStyleSheet(picked.id, picked.fields) : EMPTY_STYLE_SHEET;
    const compiled = new Map<string, CompiledStyleSheet>();
    const sheetFor = (partId: string | null): CompiledStyleSheet => {
        const part = partSheetElement(rows, links, partId);
        if (!part) return whole;
        let sheet = compiled.get(part.id);
        if (!sheet) compiled.set(part.id, (sheet = compileStyleSheet(part.id, part.fields)));
        return sheet;
    };
    return {
        sheet: whole,
        styleName: picked?.name ?? null,
        sheetFor,
        partSheets: rows
            .filter((e) => e.fields.style_scope === 'one_part')
            .map((e) => ({
                elementId: e.id,
                name: e.name,
                partIds: links.filter((l) => l.styleElementId === e.id && l.live).map((l) => l.partId),
                deletedPartIds: links.filter((l) => l.styleElementId === e.id && !l.live).map((l) => l.partId),
            })),
        alexEnabled: settings?.alexEnabled ?? false,
        shownRules: PROSE_RULE_IDS.filter((r) => proseRuleShown(r, { alexEnabled: settings?.alexEnabled ?? false, rulesOff: settings?.rulesOff ?? [], rulesOn: settings?.rulesOn ?? [] })),
        characters,
    };
}
