/**
 * The prose checks' reads and the author's acts on them (Phase 5.2, D34).
 *
 *   getSceneProseChecks      a scene's check for the editor's margin: its status
 *                            (rule 6: NOT_CHECKED is never "no notes"), its
 *                            readability, its findings — each with the text it
 *                            covered, read from the scene's current text, so
 *                            the editor places a note only where its own text
 *                            still reads the same — rules turned off and
 *                            dismissed sentences left out and counted
 *   requestSceneProseCheck   "check now": queue the scene's check (an editor
 *                            opening a scene never checked, or out of date)
 *   rerunChapterProseChecks  the author re-runs a chapter: every scene queued
 *   dismissProseFinding      one note dismissed: its rule and its sentence's
 *                            keyed hash, so it stays dismissed while the
 *                            sentence is unchanged and comes back when it changes;
 *                            the last standing note of a batch with more of the
 *                            scene after it queues the next batch (6.H-a, #83)
 *   clearProseDismissals     every dismissal of the book removed
 *   getProseCheckSettings / saveProseCheckSettings   rules off for the book, the
 *                            inclusive-language switch (off by default), the
 *                            style sheet in use, character names that look alike
 *
 * `bible.view` reads, `bible.edit` acts. The PRODUCT NEVER APPLIES AN EDIT: a
 * suggestion is applied by the author, in the editor, through its autosave
 * (D34 item 4); nothing here writes a scene, and nothing here reaches a model.
 * Settings and dismissals are audited with ids and codes only.
 */
import { Prisma } from '@prisma/client';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { logEvent } from '@/app-layer/events/audit';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { ManuscriptChapterRepository, ManuscriptPartRepository, ManuscriptSceneRepository } from '@/app-layer/repositories/manuscript.repository';
import { ProseCheckRepository } from '@/app-layer/repositories/prose-check.repository';
import { ManuscriptIdParam } from '@/app-layer/schemas/manuscript';
import { DismissProseFindingInput, ProseCheckSettingsInput, StyleSheetPartsInput } from '@/app-layer/schemas/prose-checks';
import { runInWorkspaceContext } from '@/lib/db/rls-middleware';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors/types';
import { proseConfigKey, proseTextKey } from '@/lib/prose-checks/keys';
import { sceneProseText } from '@/lib/prose-checks/scene-text';
import { similarNamePairs } from '@/lib/prose-checks/similar-names';
import { parseFindingDetail } from '@/lib/prose-checks/storage';
import {
    PROSE_CHAPTER_RERUN_MAX,
    PROSE_DISMISSALS_PER_BOOK_MAX,
    PROSE_FINDINGS_PER_SCENE_MAX,
    PROSE_RULES,
    PROSE_RULES_VERSION,
    isProseRuleId,
    proseRuleShown,
    readabilityBand,
    type ProseCheckSettingsView,
    type ProseCheckStatus,
    type ProseFindingView,
    type ProseRuleId,
    type SceneProseChecksView,
} from '@/lib/prose-checks/vocabulary';
import { PARTS_PER_MANUSCRIPT_MAX } from '@/lib/manuscript/vocabulary';
import { requireNovel } from './bible-common';
import { requireChapter, requireScene } from './manuscript-common';
import { readBookCheckSetup } from './prose-check-setup';
import { scheduleProseCheck, type EnqueueProseCheck, type ProseCheckScheduled } from './prose-check-schedule';
import { requireWritableNovel } from './book-writability';

/** Similar-name pairs the settings list at most. */
const SIMILAR_PAIRS_SHOWN = 50;

function statusOf(check: { textKey: string; rulesVersion: number; configKey: string } | null, currentTextKey: string, currentConfigKey: string): ProseCheckStatus {
    if (!check) return 'NOT_CHECKED';
    if (check.textKey !== currentTextKey) return 'PENDING';
    if (check.rulesVersion !== PROSE_RULES_VERSION || check.configKey !== currentConfigKey) return 'OUTDATED';
    return 'CHECKED';
}

/** A scene's prose check, as the editor's margin reads it (`bible.view`). */
export async function getSceneProseChecks(ctx: WorkspaceRequestContext, bookId: string, sceneId: string): Promise<SceneProseChecksView> {
    await assertPermission(ctx, 'bible.view');
    const id = ManuscriptIdParam.parse(sceneId);
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        const scene = await ManuscriptSceneRepository.find(db, ctx.workspaceId, bookId, id);
        if (!scene) throw new NotFoundError('Scene not found.');
        const setup = await readBookCheckSetup(db, ctx.workspaceId, bookId);
        // The scene's own sheet (its part's, else the book's: the D37 addendum A), so a change to one part's sheet makes
        // only that part's scenes OUTDATED.
        const sheet = setup.sheetFor((await ManuscriptChapterRepository.find(db, ctx.workspaceId, bookId, scene.chapterId))?.partId ?? null);
        const check = await ProseCheckRepository.findCheck(db, ctx.workspaceId, bookId, id);
        const status = statusOf(check, proseTextKey(ctx.workspaceId, scene.text), proseConfigKey(ctx.workspaceId, sheet, setup.alexEnabled));
        const base: SceneProseChecksView = {
            sceneId: id,
            status,
            checkedRevision: check?.revision ?? null,
            textCut: check?.textCut ?? false,
            findingsCut: check?.findingsCut ?? false,
            batch: { number: check?.batch ?? 1, more: (check?.nextFrom ?? null) !== null, handled: false },
            wordsChecked: check?.wordsChecked ?? 0,
            readability:
                check && check.readingEase !== null && check.gradeLevel !== null
                    ? { words: check.wordsChecked, sentences: check.sentences, readingEase: check.readingEase, gradeLevel: check.gradeLevel, band: readabilityBand(check.readingEase) }
                    : null,
            styleSheetElementId: sheet.elementId,
            rulesNotRun: (check?.rulesNotRun ?? []).filter(isProseRuleId),
            findings: [],
            dismissed: 0,
            hiddenByRule: 0,
        };
        // A check of another text has no valid offsets: nothing to place.
        if (!check || status === 'PENDING') return base;
        const settings = await ProseCheckRepository.findSettings(db, ctx.workspaceId, bookId);
        const shownUnder = { alexEnabled: setup.alexEnabled, rulesOff: settings?.rulesOff ?? [], rulesOn: settings?.rulesOn ?? [] };
        const rows = await ProseCheckRepository.listFindings(db, ctx.workspaceId, check.id, PROSE_FINDINGS_PER_SCENE_MAX);
        const dismissed = await ProseCheckRepository.dismissedKeys(db, ctx.workspaceId, bookId, rows.map((r) => r.sentenceKey));
        const text = sceneProseText(scene.text).text;
        const findings: ProseFindingView[] = [];
        let hiddenByRule = 0;
        let dismissedCount = 0;
        for (const r of rows) {
            if (!isProseRuleId(r.ruleId)) continue;
            // A rule turned off, an opt-in rule not turned on, the inclusive-language check with its switch off.
            if (!proseRuleShown(r.ruleId, shownUnder)) {
                hiddenByRule++;
                continue;
            }
            if (dismissed.has(`${r.ruleId}\u0000${r.sentenceKey}`)) {
                dismissedCount++;
                continue;
            }
            if (r.end > text.length) continue;
            const detail = parseFindingDetail(r.detail);
            const s = detail.suggestion;
            findings.push({
                id: r.id,
                ruleId: r.ruleId,
                severity: r.severity === 'WARNING' ? 'WARNING' : 'NOTE',
                start: r.start,
                end: r.end,
                matched: text.slice(r.start, r.end),
                params: detail.params,
                suggestion: s && PROSE_RULES[r.ruleId].suggests && s.end <= text.length ? { ...s, matched: text.slice(s.start, s.end) } : null,
            });
        }
        return { ...base, batch: { ...base.batch, handled: findings.length === 0 && rows.every((r) => r.end <= text.length) }, findings, dismissed: dismissedCount, hiddenByRule };
    });
}

/** Queue a scene's check now (`bible.edit`): the editor's "check now", for a scene never checked or out of date. */
export async function requestSceneProseCheck(ctx: WorkspaceRequestContext, bookId: string, sceneId: string, deps: { enqueue?: EnqueueProseCheck } = {}): Promise<{ scheduled: ProseCheckScheduled }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(sceneId);
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await requireScene(db, ctx, bookId, id);
    });
    return { scheduled: await scheduleProseCheck(ctx.workspaceId, id, { delayMs: 0, enqueue: deps.enqueue }) };
}

/** Re-run a chapter's checks (`bible.edit`): every scene queued (at most `PROSE_CHAPTER_RERUN_MAX`; the rest are counted). */
export async function rerunChapterProseChecks(
    ctx: WorkspaceRequestContext,
    bookId: string,
    chapterId: string,
    deps: { enqueue?: EnqueueProseCheck } = {},
): Promise<{ queued: number; notQueued: number; scheduled: ProseCheckScheduled }> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(chapterId);
    const sceneIds = await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        await requireChapter(db, ctx, bookId, id);
        return ProseCheckRepository.chapterSceneIds(db, ctx.workspaceId, bookId, id, PROSE_CHAPTER_RERUN_MAX + 1);
    });
    const take = sceneIds.slice(0, PROSE_CHAPTER_RERUN_MAX);
    let queued = 0;
    let scheduled: ProseCheckScheduled = 'SCHEDULED';
    for (const sceneId of take) {
        const r = await scheduleProseCheck(ctx.workspaceId, sceneId, { delayMs: 0, enqueue: deps.enqueue });
        if (r !== 'SCHEDULED') {
            scheduled = r;
            break;
        }
        queued++;
    }
    return { queued, notQueued: sceneIds.length - queued, scheduled };
}

/** Dismiss one note (`bible.edit`): its rule and its sentence's key, so it stays dismissed while the sentence reads the same. */
export async function dismissProseFinding(
    ctx: WorkspaceRequestContext,
    bookId: string,
    input: unknown,
    deps: { enqueue?: EnqueueProseCheck } = {},
): Promise<{ dismissed: true; nextBatch: ProseCheckScheduled | null }> {
    await assertPermission(ctx, 'bible.edit');
    const done = await runInWorkspaceContext(ctx, async (db) => {
        // The book first: a deleted book answers 404 whatever the body says.
        await requireWritableNovel(db, ctx, bookId);
        const parsed = DismissProseFindingInput.parse(input);
        const finding = await ProseCheckRepository.findFinding(db, ctx.workspaceId, parsed.findingId);
        if (!finding || finding.check.bookId !== bookId) throw new NotFoundError('That note is gone.', { reason: 'FINDING_GONE' });
        await ProseCheckRepository.dismiss(db, ctx.workspaceId, bookId, finding.ruleId, finding.sentenceKey, PROSE_DISMISSALS_PER_BOOK_MAX);
        // The batch handled (#83): no note of a shown rule left standing on a check with more of the scene after it.
        const handled =
            finding.check.nextFrom !== null &&
            (await ProseCheckRepository.standingNotes(db, ctx.workspaceId, bookId, finding.check.id, (await readBookCheckSetup(db, ctx.workspaceId, bookId)).shownRules)) === 0;
        // AUDIT LAST: ids and the rule, never the sentence.
        await logEvent(ctx, { action: 'PROSE_FINDING_DISMISSED', entityType: 'ProseFinding', entityId: finding.id, details: { bookId, sceneId: finding.check.sceneId, ruleId: finding.ruleId } }, { db });
        return { sceneId: finding.check.sceneId, handled };
    });
    // After the commit: the next batch's check reads the dismissal.
    const nextBatch = done.handled ? await scheduleProseCheck(ctx.workspaceId, done.sceneId, { delayMs: 0, enqueue: deps.enqueue }) : null;
    return { dismissed: true as const, nextBatch };
}

/** Remove every dismissal of the book (`bible.edit`): the notes come back at the next read. */
export async function clearProseDismissals(ctx: WorkspaceRequestContext, bookId: string): Promise<{ cleared: number }> {
    await assertPermission(ctx, 'bible.edit');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        const cleared = await ProseCheckRepository.clearDismissals(db, ctx.workspaceId, bookId);
        await logEvent(ctx, { action: 'PROSE_DISMISSALS_CLEARED', entityType: 'Book', entityId: bookId, details: { bookId, cleared } }, { db });
        return { cleared };
    });
}

/** The book's prose-check settings (`bible.view`). */
export async function getProseCheckSettings(ctx: WorkspaceRequestContext, bookId: string): Promise<ProseCheckSettingsView> {
    await assertPermission(ctx, 'bible.view');
    return runInWorkspaceContext(ctx, async (db) => {
        await requireNovel(db, ctx, bookId);
        const setup = await readBookCheckSetup(db, ctx.workspaceId, bookId);
        const settings = await ProseCheckRepository.findSettings(db, ctx.workspaceId, bookId);
        const pairs = similarNamePairs(setup.characters);
        return {
            alexEnabled: settings?.alexEnabled ?? false,
            rulesOff: (settings?.rulesOff ?? []).filter(isProseRuleId),
            rulesOn: (settings?.rulesOn ?? []).filter(isProseRuleId),
            dismissals: await ProseCheckRepository.countDismissals(db, ctx.workspaceId, bookId),
            styleSheet: setup.sheet.elementId && setup.styleName !== null ? { elementId: setup.sheet.elementId, name: setup.styleName } : null,
            partSheets: setup.partSheets.map((p) => ({ elementId: p.elementId, name: p.name, partIds: p.partIds, deletedParts: p.deletedPartIds.length })),
            parts: (await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX)).map((p) => ({ id: p.id, title: p.title })),
            similarNames: pairs.slice(0, SIMILAR_PAIRS_SHOWN).map((p) => ({ a: { id: p.a.id, name: p.a.name }, b: { id: p.b.id, name: p.b.name }, why: p.why })),
            similarNamesCut: pairs.length > SIMILAR_PAIRS_SHOWN,
        };
    });
}

/** Replace the book's settings (`bible.edit`): the inclusive-language switch and the rules off. Audited (codes only). */
export async function saveProseCheckSettings(ctx: WorkspaceRequestContext, bookId: string, input: unknown): Promise<ProseCheckSettingsView> {
    await assertPermission(ctx, 'bible.edit');
    await runInWorkspaceContext(ctx, async (db) => {
        // The book first: a deleted book answers 404 whatever the body says.
        await requireWritableNovel(db, ctx, bookId);
        const parsed = ProseCheckSettingsInput.safeParse(input);
        if (!parsed.success) throw new ValidationError('Those settings are not valid.', { reason: 'UNKNOWN_RULE' });
        // An opt-in rule is off unless on: naming it in `rulesOff` says nothing, so it is not stored there.
        const rulesOff = [...new Set(parsed.data.rulesOff)].filter((r) => !PROSE_RULES[r].optIn).sort() as ProseRuleId[];
        const rulesOn = [...new Set(parsed.data.rulesOn)].sort() as ProseRuleId[];
        const before = await ProseCheckRepository.findSettings(db, ctx.workspaceId, bookId);
        const saved = await ProseCheckRepository.saveSettings(db, ctx.workspaceId, bookId, { alexEnabled: parsed.data.alexEnabled, rulesOff, rulesOn });
        const changed =
            (before?.alexEnabled ?? false) !== saved.alexEnabled ||
            JSON.stringify(before?.rulesOff ?? []) !== JSON.stringify(saved.rulesOff) ||
            JSON.stringify(before?.rulesOn ?? []) !== JSON.stringify(saved.rulesOn);
        if (changed) {
            await logEvent(
                ctx,
                { action: 'PROSE_CHECK_SETTINGS_CHANGED', entityType: 'Book', entityId: bookId, details: { bookId, alexEnabled: saved.alexEnabled, rulesOff: saved.rulesOff, rulesOn: saved.rulesOn } },
                { db },
            );
        }
    });
    return getProseCheckSettings(ctx, bookId);
}

/**
 * The parts a PART-SCOPED style sheet covers (`bible.edit`; the owner's decision of 2026-12-03, the D37 addendum A):
 * the LIVE parts it names replaced whole by `partIds` (a deleted part keeps its link: restored, its sheet applies
 * again). 404 for an element that is not one of the book's STYLE elements or a part that is not one of its live parts;
 * 409 STYLE_SHEET_NOT_PART_SCOPED for a sheet not scoped to one part; 409 STYLE_PART_TAKEN (with the parts, ids only)
 * for a part another sheet covers — a part has one part sheet at most, which the database's unique key holds too.
 * A part held only by a sheet NO LONGER scoped to one part is not taken (A-55): that link governs nothing (a re-scoped
 * sheet covers no part) and no page shows it, so it is released, in the same transaction, to the sheet that asks.
 * Under the book's part-sheet lock, so two saves never both claim a part. Audited with ids and counts.
 */
export async function setStyleSheetParts(ctx: WorkspaceRequestContext, bookId: string, elementId: string, input: unknown): Promise<ProseCheckSettingsView> {
    await assertPermission(ctx, 'bible.edit');
    const id = ManuscriptIdParam.parse(elementId);
    await runInWorkspaceContext(ctx, async (db) => {
        await requireWritableNovel(db, ctx, bookId);
        const parsed = StyleSheetPartsInput.safeParse(input);
        if (!parsed.success) throw new ValidationError('Those parts are not valid.', { reason: 'INVALID_PARTS' });
        const partIds = [...new Set(parsed.data.partIds)].sort();
        await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'style-sheet-parts:' + bookId}))`;
        const element = await ProseCheckRepository.styleElement(db, ctx.workspaceId, bookId, id);
        if (!element) throw new NotFoundError('Style sheet not found.');
        if (element.scope !== 'one_part') throw new ConflictError('Only a style sheet scoped to one part covers parts.', { reason: 'STYLE_SHEET_NOT_PART_SCOPED' });
        const live = new Set((await ManuscriptPartRepository.list(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX)).map((p) => p.id));
        if (partIds.some((p) => !live.has(p))) throw new NotFoundError('Part not found.');
        const links = await ProseCheckRepository.stylePartLinks(db, ctx.workspaceId, bookId, PARTS_PER_MANUSCRIPT_MAX * 2);
        const conflicting = links.filter((l) => l.styleElementId !== id && partIds.includes(l.partId));
        const holders = [...new Set(conflicting.map((l) => l.styleElementId))];
        const partScoped = await ProseCheckRepository.partScopedAmong(db, ctx.workspaceId, bookId, holders);
        const taken = partIds.filter((p) => conflicting.some((l) => l.partId === p && partScoped.has(l.styleElementId)));
        if (taken.length > 0) throw new ConflictError('Another style sheet covers that part.', { reason: 'STYLE_PART_TAKEN', partIds: taken });
        // Every part asked for is free but for links of sheets re-scoped since: those go first, so the unique key admits the new ones.
        const released = await ProseCheckRepository.releaseStyleParts(db, ctx.workspaceId, bookId, holders, partIds);
        const mine = new Set(links.filter((l) => l.styleElementId === id).map((l) => l.partId));
        let changed: { added: number; removed: number };
        try {
            changed = await ProseCheckRepository.replaceStyleParts(db, ctx.workspaceId, bookId, id, partIds, mine);
        } catch (err) {
            // The unique key: a part another sheet took (only reachable past the lock, but never a silent drop).
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('Another style sheet covers that part.', { reason: 'STYLE_PART_TAKEN', partIds });
            throw err;
        }
        if (changed.added > 0 || changed.removed > 0 || released > 0) {
            await logEvent(
                ctx,
                { action: 'STYLE_SHEET_PARTS_CHANGED', entityType: 'BibleElement', entityId: id, details: { bookId, parts: partIds.length, added: changed.added, removed: changed.removed, released } },
                { db },
            );
        }
    });
    return getProseCheckSettings(ctx, bookId);
}
