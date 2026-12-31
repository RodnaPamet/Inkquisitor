/**
 * THE PATTERNS PAGE (Phase 8.2; D51, D65, hazard 12): the built-in catalogue as the page reads it. Nothing on it is
 * an author's, and nothing here writes anything, calls a model or runs the engine: the catalogue is mounted once a
 * process (`catalogueMount`, at boot in a server) and the page reads what its record says.
 *
 *   the switch    PATTERNS (`patternsSwitchOn`, D65); off, every call is a 404
 *   the key       `patterns.view` (every member and every collaborator, on every plan)
 *   the answer    NOT_PRESENT: no catalogue is committed yet, said as such (rule 6); a catalogue that does not mount is
 *                 503 CATALOGUE_NOT_MOUNTABLE with each failure's code and where, never a word of the texts; a mounted
 *                 one is every pattern's roles, steps and constraints, where it occurs in each work (each passage the
 *                 translator's words, bounded, with the citation), which patterns both works share, and each work's
 *                 coverage, judged per unit (D112): an absence reads "not found in the reviewed dissection" over a
 *                 work whose every unit is covered, "not found in the units reviewed so far" (with how many are left)
 *                 when it is not found in the covered ones, "not checked" otherwise
 */
import { env } from '@/env';
import type { WorkspaceRequestContext } from '@/app-layer/types';
import { assertPermission } from '@/app-layer/policies/permission.policy';
import { deploymentPackRecordMode } from '@/app-layer/usecases/interview-packs';
import { NotFoundError, ServiceUnavailableError } from '@/lib/errors/types';
import { catalogueMount, type CatalogueMount, type MountedCatalogue } from '@/lib/patterns/catalogue/mount';
import { PAGE_WITNESSES_MAX, PASSAGE_CONTEXT_CHARS, type PatternsConstraintView, type PatternsPageView, type PatternsPatternView, type PatternsWorkView } from '@/lib/patterns/catalogue/patterns-view';
import { occurrenceCitation } from '@/lib/patterns/catalogue/review';
import { patternsSwitchOn } from '@/lib/patterns/switch';

/** Where the page reads the catalogue from; a test points it at a fixture. */
export interface PatternsPageDeps {
    readonly mount?: () => CatalogueMount;
}

/** Is the patterns page offered in this deployment (the PATTERNS switch; the page and the navigation ask). */
export function patternsPageOffered(): boolean {
    return patternsSwitchOn(env.PATTERNS);
}

const TRANSLATOR = { commedia: 'Longfellow', odyssey: 'Butler' } as const;

/** The passage around a quote, cut at whitespace so no word is halved. */
function around(text: string, start: number, end: number): { before: string; after: string } {
    let from = Math.max(0, start - PASSAGE_CONTEXT_CHARS);
    if (from > 0) {
        const cut = [text.indexOf(' ', from), text.indexOf('\n', from)].filter((i) => i >= 0 && i < start);
        if (cut.length > 0) from = Math.min(...cut) + 1;
    }
    let to = Math.min(text.length, end + PASSAGE_CONTEXT_CHARS);
    if (to < text.length) {
        const cut = Math.max(text.lastIndexOf(' ', to), text.lastIndexOf('\n', to));
        if (cut > end) to = cut;
    }
    return { before: text.slice(from, start), after: text.slice(end, to) };
}

function viewOf(c: MountedCatalogue): PatternsPageView {
    const works: PatternsWorkView[] = c.works.map((w) => ({ work: w.work, translator: TRANSLATOR[w.work], units: w.units, covered: w.covered.length, partial: w.uncovered.length > 0 }));
    const byWork = new Map(c.works.map((w) => [w.work, w] as const));
    const evidence = new Map(c.evidence.map((e) => [e.name, e] as const));
    const shared = new Set(c.shared);
    const patterns: PatternsPatternView[] = c.patterns.map((p) => {
        const stepLabel = new Map(p.steps.map((s) => [s.key, s.label] as const));
        const roleLabel = new Map(p.roles.map((r) => [r.key, r.label] as const));
        const frameLabel = new Map((p.frames ?? []).map((f) => [f.key, f.label] as const));
        const itemLabel = (k: string) => stepLabel.get(k) ?? frameLabel.get(k) ?? k;
        const constraints: PatternsConstraintView[] = (p.constraints ?? []).map((k) => {
            if (k.kind === 'BEFORE' || k.kind === 'AFTER') return { kind: k.kind, a: itemLabel(k.a), b: itemLabel(k.b), order: k.order };
            if (k.kind === 'DISTINCT' || k.kind === 'SAME') return { kind: k.kind, a: roleLabel.get(k.a) ?? k.a, b: roleLabel.get(k.b) ?? k.b };
            return { kind: 'INSIDE', item: itemLabel(k.item), frame: frameLabel.get(k.frame) ?? k.frame };
        });
        const e = evidence.get(p.name);
        return {
            name: p.name,
            label: p.label,
            definition: p.definition,
            roles: p.roles.map((r) => ({ key: r.key, label: r.label })),
            steps: p.steps.map((s) => ({ key: s.key, label: s.label })),
            frames: (p.frames ?? []).map((f) => ({ key: f.key, label: f.label })),
            constraints,
            shared: shared.has(p.name),
            works: (e?.works ?? []).map((we) => {
                const w = byWork.get(we.work);
                return {
                    work: we.work,
                    witnessCount: we.witnesses.length,
                    cut: we.cut,
                    absent: we.witnesses.length > 0 ? null : we.absent === 'NOT_FOUND' || we.absent === 'NOT_FOUND_IN_REVIEWED' ? we.absent : ('UNKNOWN' as const),
                    witnesses: we.witnesses.slice(0, PAGE_WITNESSES_MAX).map((wit) => ({
                        passages: p.steps.flatMap((s) => {
                            const o = w?.occurrences.get(wit.steps[s.key] ?? '');
                            if (w === undefined || o === undefined) return [];
                            const text = w.textOf(o.unit);
                            const ctx = text === null ? { before: '', after: '' } : around(text, o.start, o.end);
                            return [{ step: s.label, citation: occurrenceCitation(o), before: ctx.before, quote: o.quote, after: ctx.after, gloss: o.gloss }];
                        }),
                    })),
                };
            }),
        };
    });
    return { state: 'MOUNTED', works, patterns, shared: c.shared.filter((n) => shared.has(n)) };
}

/** The patterns page: 404 off, 503 when the catalogue does not mount, NOT_PRESENT when none is committed. */
export async function getPatternsPage(ctx: WorkspaceRequestContext, deps: PatternsPageDeps = {}): Promise<PatternsPageView> {
    await assertPermission(ctx, 'patterns.view');
    if (!patternsPageOffered()) throw new NotFoundError('Not found.');
    const mount = deps.mount?.() ?? catalogueMount({ mode: deploymentPackRecordMode() });
    if (mount.state === 'NOT_PRESENT') return { state: 'NOT_PRESENT' };
    if (mount.state === 'REFUSED') throw new ServiceUnavailableError('The story-pattern catalogue cannot be mounted.', { reason: 'CATALOGUE_NOT_MOUNTABLE', failures: mount.failures.map((f) => ({ code: f.code, where: f.where })) });
    return viewOf(mount.catalogue);
}
