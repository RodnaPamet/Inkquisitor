/**
 * A synthetic pattern for the proposal suites (8.4a): a guide leads a ward, warns them, and the ward goes home, the two
 * bound by guidance. Every label and definition carries a MARKER, a made-up word no other fixture holds, so a suite can
 * plant the catalogue's wording and show it reaches no bible column, thread, name or model request (D55).
 */
import type { PlanDeps } from '@/app-layer/usecases/recombination-plans';
import type { CatalogueMount } from '@/lib/patterns/catalogue/mount';
import { parseCataloguePatterns } from '@/lib/patterns/catalogue/patterns-file';

export const PROPOSAL_MARKER = 'quillowmere';

const PATTERNS = {
    format: 'inkquisitor-pattern-catalogue-patterns/1',
    patterns: [
        {
            name: 'FixtureWarnedWard',
            label: `a ${PROPOSAL_MARKER} warning heeded on the way home`,
            definition: `A ${PROPOSAL_MARKER} guide leads a ward, warns them, and later the ward goes home.`,
            roles: [
                { key: 'guide', label: `the ${PROPOSAL_MARKER} guide` },
                { key: 'ward', label: `the ${PROPOSAL_MARKER} ward` },
                { key: 'home', label: `the ${PROPOSAL_MARKER} home` },
            ],
            steps: [
                { key: 'led', move: 'GUIDE', slots: { guide: 'guide', ward: 'ward' }, label: `the ${PROPOSAL_MARKER} leading` },
                { key: 'warned', move: 'WARN', slots: { warner: 'guide', warned: 'ward' }, label: `the ${PROPOSAL_MARKER} warning` },
                { key: 'back', move: 'RETURN', slots: { traveller: 'ward', home: 'home' }, label: `the ${PROPOSAL_MARKER} return` },
            ],
            ties: [{ tie: 'GUIDANCE', a: 'guide', b: 'ward' }],
            constraints: [
                { kind: 'BEFORE', a: 'led', b: 'back', order: 'STORY' },
                { kind: 'DISTINCT', a: 'guide', b: 'ward' },
            ],
        },
    ],
};

/** The pattern above as a mounted catalogue (the plan reads only its patterns). */
export function proposalPlanMount(): CatalogueMount {
    const parsed = parseCataloguePatterns(JSON.stringify(PATTERNS));
    if (!parsed.ok) throw new Error(`the proposal fixture pattern does not parse: ${JSON.stringify(parsed)}`);
    return { state: 'MOUNTED', catalogue: { patterns: parsed.file.patterns, works: [], evidence: [], shared: [], record: {} as never } } as CatalogueMount;
}

export function proposalPlanDeps(): PlanDeps {
    return { mount: proposalPlanMount };
}
